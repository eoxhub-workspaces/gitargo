import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  getOperationsTelemetry,
  clearHistoricTelemetry,
  getOperationsQuarterlyReport,
  OperationsTelemetryResponse,
  OperationsReportResponse,
  CertificateHealthItem,
  OperationMetricItem
} from "../utils/api";
import Spinner from "../components/global/Spinner";
import Modal from "../components/Modal";
import MetricChartCard from "../components/MetricChartCard";
import toast from "react-hot-toast";
import {
  ShieldExclamationIcon,
  ShieldCheckIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  CheckCircleIcon,
  ServerIcon,
  CpuChipIcon,
  ClockIcon,
  LockClosedIcon,
  ChevronRightIcon,
  DocumentTextIcon,
  TrashIcon,
  ArrowDownTrayIcon,
  ClipboardDocumentIcon,
  ClipboardDocumentCheckIcon,
  GlobeAltIcon,
  CommandLineIcon
} from "@heroicons/react/24/outline";
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from "recharts";

const POD_COLORS = [
  "#004170",
  "#0284c7",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#f97316",
  "#06b6d4",
  "#64748b",
  "#84cc16"
];

const formatUptime = (seconds: number) => {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
};

const formatBytes = (bytes: number) => {
  if (bytes === 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
};

const simplifyPodName = (podName: string) => {
  if (!podName || podName === "unknown") return "";
  let s = podName.replace(/-[a-f0-9]{8,10}-[a-z0-9]{4,6}$/i, "");
  s = s.replace(/-[a-z0-9]{5}$/i, "");
  s = s.replace(/^eoapi-(?:ro|rw)-/i, "eoapi-");
  return s || podName;
};

export const OperationsView: React.FC = () => {
  const [data, setData] = useState<OperationsTelemetryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Isolated Time Ranges per chart
  const [errorsTimeRange, setErrorsTimeRange] = useState<"24h" | "30d">("24h");
  const [latencyTimeRange, setLatencyTimeRange] = useState<"24h" | "30d">("24h");
  const [egressTimeRange, setEgressTimeRange] = useState<"24h" | "30d">("24h");
  const [jupyterTimeRange, setJupyterTimeRange] = useState<"24h" | "30d">("24h");

  // In-place Active Metrics per chart
  const [errorsActiveMetric, setErrorsActiveMetric] = useState<"errors" | "rate">("errors");
  const [latencyActiveMetric, setLatencyActiveMetric] = useState<"latency">("latency");
  const [egressActiveMetric, setEgressActiveMetric] = useState<"egress" | "rate">("egress");
  const [jupyterMetricMode, setJupyterMetricMode] = useState<"sessions" | "cpu" | "mem" | "all">("sessions");
  const [vulnsActiveMetric, setVulnsActiveMetric] = useState<"all" | "critical" | "high" | "medium" | "low">("critical");

  // Collapsible States per chart
  const [errorsCollapsed, setErrorsCollapsed] = useState(false);
  const [latencyCollapsed, setLatencyCollapsed] = useState(false);
  const [egressCollapsed, setEgressCollapsed] = useState(false);
  const [vulnsCollapsed, setVulnsCollapsed] = useState(false);
  const [jupyterCollapsed, setJupyterCollapsed] = useState(false);
  const [workflowsCollapsed, setWorkflowsCollapsed] = useState(false);
  const [workflowsTimeRange, setWorkflowsTimeRange] = useState<"24h" | "30d">("24h");
  const [workflowsActiveMetric, setWorkflowsActiveMetric] = useState<string>("all");

  const [activeModal, setActiveModal] = useState<"pods" | "crashes" | "certs" | "resources" | "vulns" | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportData, setReportData] = useState<OperationsReportResponse | null>(null);
  const [selectedQuarter, setSelectedQuarter] = useState<string>("Q4 2026");
  const [copied, setCopied] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearingHistoric, setClearingHistoric] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const res = await getOperationsTelemetry(undefined, "24h");
      setData(res);
    } catch (err: any) {
      toast.error(err.message || "Failed to load operations telemetry");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(() => {
      fetchData();
    }, 30000); // 30s auto-refresh
    return () => clearInterval(interval);
  }, [fetchData]);

  const fetchReport = async (quarterStr: string) => {
    setReportLoading(true);
    try {
      const res = await getOperationsQuarterlyReport(undefined, quarterStr);
      setReportData(res);
    } catch (err: any) {
      toast.error(err.message || "Failed to generate quarterly report");
    } finally {
      setReportLoading(false);
    }
  };

  const handleOpenReport = () => {
    setReportModalOpen(true);
  };

  const handleQuarterChange = (q: string) => {
    setSelectedQuarter(q);
    setReportData(null);
  };

  const handleCopyToClipboard = async () => {
    if (!reportData?.markdown) return;
    try {
      await navigator.clipboard.writeText(reportData.markdown);
      setCopied(true);
      toast.success("Report copied to clipboard! Ready to paste into Word or Docs.");
      setTimeout(() => setCopied(false), 3000);
    } catch (err: any) {
      toast.error("Failed to copy report to clipboard");
    }
  };

  const handleDownloadMarkdown = () => {
    if (!reportData?.markdown) return;
    const blob = new Blob([reportData.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const filename = `operations-report-${selectedQuarter.replace(/\s+/g, "-").toLowerCase()}.md`;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${filename}`);
  };

  const handleDownloadHtml = () => {
    if (!reportData?.html && !reportData?.markdown) return;
    const content = reportData.html || reportData.markdown;
    const blob = new Blob([content], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const filename = `operations-report-${selectedQuarter.replace(/\s+/g, "-").toLowerCase()}.html`;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${filename}`);
  };

  const handleConfirmClearHistoric = async () => {
    setClearingHistoric(true);
    try {
      const res = await clearHistoricTelemetry(true, 30, "all");
      if (res.success) {
        toast.success(
          `Historic data deleted (${res.deletedCount} files). Re-sync initiated!`
        );
        setClearModalOpen(false);
        await fetchData();
      } else {
        toast.error(res.reason || "Failed to clear historic data");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to clear historic data on bucket");
    } finally {
      setClearingHistoric(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-full min-h-[400px]">
        <Spinner />
      </div>
    );
  }

  const summary = data?.summary || {
    totalPods: 0,
    runningPods: 0,
    failingPods: 0,
    crashLoopingPods: 0,
    totalRestarts: 0,
    totalErrors: 0,
    vulnerabilities: { critical: 0, high: 0, medium: 0, low: 0 },
    cpuUsageCores: 0,
    memoryUsageBytes: 0
  };

  const rawItems = data?.items || [];
  const items = rawItems.filter((i) => i.pod && i.pod !== "unknown" && i.pod !== "");
  const certificates = data?.certificates || [];
  const resourceSpikes = data?.resourceSpikes || [];

  // Active Failing Pods
  const failingPods = items.filter(
    (item) =>
      item.status !== "Terminated" &&
      (item.is_failing ||
        item.is_crashloop ||
        (item.status !== "Running" &&
          item.status !== "Succeeded" &&
          item.status !== "Completed"))
  );
  const crashLoopingPods = items.filter((item) => item.is_crashloop);

  const expiringCerts = certificates.filter((c) => c.isExpiringSoon || c.isExpired);
  const hasSpikes = resourceSpikes.length > 0;
  const hasCriticalVulns = (summary.vulnerabilities?.critical || 0) > 0;
  const totalLogErrors = summary.totalErrors || 0;
  const vulns = summary.vulnerabilities || { critical: 0, high: 0, medium: 0, low: 0 };
  const totalVulns = (vulns.critical || 0) + (vulns.high || 0) + (vulns.medium || 0) + (vulns.low || 0);

  const workflows = data?.workflows || {
    total: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
    totalCpuDurationSeconds: 0,
    totalMemoryDurationBytes: 0,
    hourlyTrend: [],
    dailyTrend: [],
    items: []
  };

  const workflowPoints = workflowsTimeRange === "24h"
    ? (workflows.hourlyTrend && workflows.hourlyTrend.length > 0 ? workflows.hourlyTrend : [])
    : (workflows.dailyTrend && workflows.dailyTrend.length > 0 ? workflows.dailyTrend : []);

  // Determine overall workspace health state
  const isCritical = failingPods.length > 0 || certificates.some((c) => c.isExpired);
  const isWarning = !isCritical && (hasSpikes || expiringCerts.length > 0 || hasCriticalVulns);

  // Helper to parse resource memory strings like 10.8G, 512Mi, etc.
  const parseResourceMemory = (memStr?: string | null): number => {
    if (!memStr) return 0;
    const str = memStr.trim();
    const num = parseFloat(str);
    if (isNaN(num)) return 0;
    if (str.endsWith("Gi") || str.endsWith("G")) return num * 1024 * 1024 * 1024;
    if (str.endsWith("Mi") || str.endsWith("M")) return num * 1024 * 1024;
    if (str.endsWith("Ki") || str.endsWith("K")) return num * 1024;
    return num;
  };

  // JupyterLab User Sessions (jupyter-<username>-worker)
  const jupyterSessions = items.filter(
    (item) =>
      item.pod &&
      (item.pod.startsWith("jupyter-") || Boolean(item.jupyter_user)) &&
      item.status !== "Terminated"
  );

  const uniqueJupyterUsers = new Set(
    jupyterSessions.map((j) => j.jupyter_user || j.pod.replace(/^jupyter-(.+?)(?:-worker)?$/, "$1"))
  ).size;

  const totalGpus = jupyterSessions.reduce((acc, j) => {
    const gpuNum = parseInt(j.gpu_limit || "0", 10);
    return acc + (isNaN(gpuNum) ? 0 : gpuNum);
  }, 0);

  let totalJupyterReqCpu = 0;
  let totalJupyterLimCpu = 0;
  let totalJupyterReqMemBytes = 0;
  let totalJupyterLimMemBytes = 0;

  for (const s of jupyterSessions) {
    if (s.cpu_request) {
      const v = parseFloat(s.cpu_request);
      if (!isNaN(v)) totalJupyterReqCpu += s.cpu_request.endsWith("m") ? v / 1000 : v;
    }
    if (s.cpu_limit) {
      const v = parseFloat(s.cpu_limit);
      if (!isNaN(v)) totalJupyterLimCpu += s.cpu_limit.endsWith("m") ? v / 1000 : v;
    }
    if (s.memory_request) {
      totalJupyterReqMemBytes += parseResourceMemory(s.memory_request);
    }
    if (s.memory_limit) {
      totalJupyterLimMemBytes += parseResourceMemory(s.memory_limit);
    }
  }

  const allocatedMemText = totalJupyterLimMemBytes > 0
    ? `${formatBytes(totalJupyterLimMemBytes)} Limit (${totalJupyterReqMemBytes > 0 ? formatBytes(totalJupyterReqMemBytes) : "0 B"} Req)`
    : (jupyterSessions.length > 0 ? "Dynamic" : "0 B");

  const allocatedCpuText = totalJupyterLimCpu > 0
    ? `${totalJupyterLimCpu.toFixed(1)} Cores Limit (${totalJupyterReqCpu.toFixed(1)} Req)`
    : (jupyterSessions.length > 0 ? "Dynamic" : "0 Cores");

  const jupyterPoints = jupyterTimeRange === "24h"
    ? ((data?.trends as any)?.hourlyJupyterSessions?.points || (data?.trends as any)?.jupyterSessions?.points || [])
    : ((data?.trends as any)?.dailyJupyterSessions?.points || (data?.trends as any)?.jupyterSessions?.points || []);

  const peakJupyterSessions = Math.max(0, ...jupyterPoints.map((p: any) => p.sessions || 0));
  const peakAllocCpu = Math.max(0, ...jupyterPoints.map((p: any) => p.cpuLimit || 0));
  const peakUsedCpu = Math.max(0, ...jupyterPoints.map((p: any) => p.cpuUsage || 0));
  const peakAllocMemGb = Math.max(0, ...jupyterPoints.map((p: any) => p.memLimitGb || 0));
  const peakUsedMemGb = Math.max(0, ...jupyterPoints.map((p: any) => p.memUsageGb || 0));
  const peakJupyterGpus = Math.max(0, ...jupyterPoints.map((p: any) => p.gpus || 0));

  const displayedJupyterList = jupyterTimeRange === "24h"
    ? ((data?.trends as any)?.hourlyJupyterSessions?.items || (data?.trends as any)?.jupyterSessions?.items24h || jupyterSessions)
    : ((data?.trends as any)?.dailyJupyterSessions?.items || (data?.trends as any)?.jupyterSessions?.items30d || jupyterSessions);

  const displayJupyterSessions = jupyterTimeRange === "30d"
    ? (displayedJupyterList.length > 0 ? displayedJupyterList.length : peakJupyterSessions)
    : (displayedJupyterList.length > 0 ? displayedJupyterList.length : (jupyterSessions.length > 0 ? jupyterSessions.length : peakJupyterSessions));

  const displayJupyterCpuText = jupyterSessions.length > 0
    ? allocatedCpuText
    : (peakAllocCpu > 0 || peakUsedCpu > 0 ? `${peakAllocCpu > 0 ? `${peakAllocCpu.toFixed(1)} Cores` : ""}${peakUsedCpu > 0 ? ` (${peakUsedCpu.toFixed(2)} Used)` : ""}` : "0 Cores");
  const displayJupyterMemText = jupyterSessions.length > 0
    ? allocatedMemText
    : (peakAllocMemGb > 0 || peakUsedMemGb > 0 ? `${peakAllocMemGb > 0 ? `${peakAllocMemGb.toFixed(1)} GB` : ""}${peakUsedMemGb > 0 ? ` (${peakUsedMemGb.toFixed(2)} GB Used)` : ""}` : "0 B");
  const displayJupyterGpus = jupyterSessions.length > 0 ? totalGpus : peakJupyterGpus;

  const formatResourceMemory = (val?: string | number | null): string => {
    if (!val || val === "unlimited" || val === "0") return val ? String(val) : "unlimited";
    const num = parseFloat(String(val));
    if (isNaN(num)) return String(val);
    if (num > 10 * 1024 * 1024) {
      return formatBytes(num);
    }
    return String(val);
  };

  // Formatting Loki data with per-pod curves, excluding "unknown"
  const rawHourlyData = data?.trends?.hourlyLogErrors;
  const rawDailyData = data?.trends?.dailyLogErrors;
  const activeErrorSource = errorsTimeRange === "24h" ? rawHourlyData : (rawDailyData || rawHourlyData);
  const rawLogPoints = (activeErrorSource && "points" in activeErrorSource ? activeErrorSource.points : []) || [];
  const logPoints = rawLogPoints.map((pt) => {
    const cleanPt = { ...pt };
    delete cleanPt.unknown;
    return cleanPt;
  });
  const activeLogPods = ((activeErrorSource && "pods" in activeErrorSource ? activeErrorSource.pods : []) || []).filter(
    (p) => p && p !== "unknown"
  );

  const detectedLogPods = activeLogPods.length > 0
    ? activeLogPods
    : Array.from(
        logPoints.reduce((acc, pt) => {
          for (const k of Object.keys(pt)) {
            if (k !== "time" && k !== "timestamp" && k !== "totalErrors" && k !== "date" && k !== "unknown") {
              if (Number((pt as any)[k]) > 0) acc.add(k);
            }
          }
          return acc;
        }, new Set<string>())
      );

  const periodTotalErrors = logPoints.reduce((sum, p) => sum + (Number(p.totalErrors) || 0), 0);
  const displayedTotalErrors = periodTotalErrors > 0 ? periodTotalErrors : totalLogErrors;

  // Real recorded daily history from cold storage
  const dailyHistory = (data?.trends?.dailyHistory || []).filter(
    (d) =>
      d.activePods > 0 ||
      d.errorCount > 0 ||
      d.restartCount > 0 ||
      d.source === "live" ||
      (d.vulnerabilities?.critical || 0) > 0 ||
      (d.vulnerabilities?.high || 0) > 0
  );

  const dailyVulnsData = (dailyHistory || []).map((d) => ({
    ...d,
    critical: d.vulnerabilities?.critical || 0,
    high: d.vulnerabilities?.high || 0,
    medium: d.vulnerabilities?.medium || 0,
    low: d.vulnerabilities?.low || 0,
    total:
      (d.vulnerabilities?.critical || 0) +
      (d.vulnerabilities?.high || 0) +
      (d.vulnerabilities?.medium || 0) +
      (d.vulnerabilities?.low || 0)
  }));
  if (dailyVulnsData.length > 0 && totalVulns > 0 && dailyVulnsData[dailyVulnsData.length - 1].total === 0) {
    dailyVulnsData[dailyVulnsData.length - 1].critical = vulns.critical || 0;
    dailyVulnsData[dailyVulnsData.length - 1].high = vulns.high || 0;
    dailyVulnsData[dailyVulnsData.length - 1].medium = vulns.medium || 0;
    dailyVulnsData[dailyVulnsData.length - 1].low = vulns.low || 0;
    dailyVulnsData[dailyVulnsData.length - 1].total = totalVulns;
  }

  // Latency trends points from trends.latencyTrend (24h) or trends.dailyLatency (30d)
  const activeLatencySource = latencyTimeRange === "24h"
    ? (data?.trends as any)?.latencyTrend
    : ((data?.trends as any)?.dailyLatency || (data?.trends as any)?.latencyTrend);
  const rawLatencyPoints = activeLatencySource?.points || [];
  const latencyPoints = rawLatencyPoints.length > 0
    ? rawLatencyPoints
    : dailyHistory.map((d) => ({
        time: d.label,
        timestamp: (d as any).timestamp || 0,
        avgLatency: d.avgResponseTimeMs || 0
      }));
  const activeLatencyServices: string[] = (activeLatencySource?.services || []).filter(
    (s: string) => s && s !== "unknown"
  );
  const hasAnyRecordedLatency = latencyPoints.some((p: any) => {
    if (p.avgLatency && p.avgLatency > 0) return true;
    for (const svc of activeLatencyServices) {
      if (p[svc] && p[svc] > 0) return true;
    }
    return false;
  });
  const avgClusterLatency = latencyPoints.length > 0
    ? latencyPoints.reduce((sum: number, p: any) => sum + (Number(p.avgLatency) || 0), 0) / latencyPoints.length
    : 0;

  // NetObserv eBPF external egress points (24h vs 30d)
  const activeEgressSource = egressTimeRange === "24h"
    ? (data?.trends as any)?.egressTrend
    : ((data?.trends as any)?.dailyEgress || (data?.trends as any)?.egressTrend);
  const rawEgressPoints = activeEgressSource?.points || [];
  const egressPoints = rawEgressPoints.length > 0
    ? rawEgressPoints
    : dailyHistory.map((d) => ({
        time: d.label,
        timestamp: (d as any).timestamp || 0,
        totalEgressBytes: (d as any).totalEgressBytes || 0
      }));
  const activeEgressWorkloads: string[] = (activeEgressSource?.workloads || []).filter(
    (w: string) => w && w !== "unknown"
  );
  const hasAnyRecordedEgress = egressPoints.some((p: any) => {
    if (p.totalEgressBytes && p.totalEgressBytes > 0) return true;
    for (const w of activeEgressWorkloads) {
      if (p[w] && p[w] > 0) return true;
    }
    return false;
  });
  const totalEgressBytes = egressPoints.reduce(
    (sum: number, p: any) => sum + (Number(p.totalEgressBytes) || 0),
    0
  );

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 overflow-y-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-200 pb-5">
        <div>
          <div className="flex items-center space-x-3">
            <h1 className="text-2xl font-bold text-[#004170]">Operations Dashboard</h1>
            <span className="flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
              <span className="w-2 h-2 mr-1.5 bg-emerald-500 rounded-full animate-pulse" />
              Live Workspace Telemetry
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Real-time anomaly sentinel, log error patterns, SSL certificates, and vulnerability status
          </p>
        </div>

        {/* Action Buttons: Export Quarterly Report & Clear Historic Data */}
        <div className="flex items-center space-x-3 flex-wrap gap-2">
          <button
            onClick={handleOpenReport}
            className="inline-flex items-center px-3.5 py-2 border border-gray-300 shadow-sm text-xs font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none transition-colors"
            title="Export quarterly operations and reliability report"
          >
            <DocumentTextIcon className="h-4 w-4 mr-1.5 text-blue-600" />
            Quarterly Report
          </button>

          <button
            onClick={() => setClearModalOpen(true)}
            disabled={!data?.coldStorage?.enabled}
            className={`inline-flex items-center px-3.5 py-2 border text-xs font-medium rounded-md shadow-sm transition-colors ${
              data?.coldStorage?.enabled
                ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:border-rose-300"
                : "border-gray-200 bg-gray-50 text-gray-400 cursor-not-allowed"
            }`}
            title={
              data?.coldStorage?.enabled
                ? "Delete historical Parquet archives on the bucket and re-extract"
                : "Cold storage is not configured"
            }
          >
            <TrashIcon className="h-4 w-4 mr-1.5 text-rose-600" />
            Clear Historic Data
          </button>
        </div>
      </div>

      {/* Top Anomaly & Operational Health Banner */}
      {isCritical ? (
        <div className="p-4 bg-rose-50 border-l-4 border-rose-500 rounded-r-md">
          <div className="flex items-start">
            <ExclamationCircleIcon className="h-5 w-5 text-rose-600 mr-2 flex-shrink-0 mt-0.5" />
            <div>
              <span className="text-sm font-bold text-rose-900">
                Action Required: Critical Issues Detected in Workspace
              </span>
              <p className="text-xs text-rose-700 mt-0.5">
                {failingPods.length > 0 && `${failingPods.length} pod(s) are actively failing or in crashloop. `}
                {certificates.some((c) => c.isExpired) && "One or more Ingress TLS certificates have expired."}
              </p>
            </div>
          </div>
        </div>
      ) : isWarning ? (
        <div className="p-4 bg-amber-50 border-l-4 border-amber-500 rounded-r-md">
          <div className="flex items-start">
            <ExclamationTriangleIcon className="h-5 w-5 text-amber-600 mr-2 flex-shrink-0 mt-0.5" />
            <div>
              <span className="text-sm font-bold text-amber-900">
                Attention: Operational Warnings Detected
              </span>
              <p className="text-xs text-amber-700 mt-0.5">
                {hasSpikes && resourceSpikes.map((s) => s.message).join(" ")}
                {expiringCerts.length > 0 &&
                  ` ${expiringCerts.length} Ingress certificate(s) expiring within 14 days.`}
                {hasCriticalVulns &&
                  ` ${summary.vulnerabilities.critical} Critical security vulnerabilities reported.`}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-4 bg-emerald-50 border-l-4 border-emerald-500 rounded-r-md">
          <div className="flex items-center">
            <CheckCircleIcon className="h-5 w-5 text-emerald-600 mr-2 flex-shrink-0" />
            <div>
              <span className="text-sm font-bold text-emerald-900">
                All Systems Nominal: Everything is Running Smoothly
              </span>
              <p className="text-xs text-emerald-700 mt-0.5">
                All pods are operational, certificates are valid, and no abnormal resource spikes were detected.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 4 Interactive Anomaly Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Card 1: Pod Health */}
        <div
          onClick={() => setActiveModal("pods")}
          className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm hover:shadow-md transition-shadow cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Workload Health</p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">
                {summary.runningPods} / {summary.totalPods}
              </h3>
              <p className="text-xs text-gray-500 mt-1">
                {failingPods.length === 0 ? "0 active failures" : `${failingPods.length} actively failing`}
              </p>
            </div>
            <div className={`p-3 rounded-lg ${failingPods.length > 0 ? "bg-rose-50 text-rose-600" : "bg-blue-50 text-[#004170]"}`}>
              <ServerIcon className="h-6 w-6" />
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-gray-100 flex items-center justify-between text-xs text-blue-600 group-hover:underline">
            <span>Inspect pods status</span>
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </div>
        </div>

        {/* Card 2: Crash Sentinel */}
        <div
          onClick={() => setActiveModal("crashes")}
          className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm hover:shadow-md transition-shadow cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Crash Sentinel</p>
              <h3 className={`text-2xl font-bold mt-1 ${failingPods.length > 0 ? "text-rose-600" : "text-emerald-600"}`}>
                {failingPods.length === 0 ? "Normal" : `${failingPods.length} Crashing`}
              </h3>
              <p className="text-xs text-gray-500 mt-1">{summary.totalRestarts} lifetime restarts</p>
            </div>
            <div className={`p-3 rounded-lg ${failingPods.length > 0 ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"}`}>
              {failingPods.length > 0 ? <ExclamationCircleIcon className="h-6 w-6" /> : <CheckCircleIcon className="h-6 w-6" />}
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-gray-100 flex items-center justify-between text-xs text-blue-600 group-hover:underline">
            <span>View crash diagnostics &amp; restarts</span>
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </div>
        </div>

        {/* Card 3: Ingress TLS Certificates */}
        <div
          onClick={() => setActiveModal("certs")}
          className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm hover:shadow-md transition-shadow cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">TLS Certificates</p>
              <h3 className={`text-2xl font-bold mt-1 ${expiringCerts.length > 0 ? "text-amber-600" : "text-gray-900"}`}>
                {certificates.length > 0 ? `${certificates.length} Monitored` : "None"}
              </h3>
              <p className="text-xs text-gray-500 mt-1">
                {expiringCerts.length > 0
                  ? `${expiringCerts.length} expiring soon`
                  : certificates.length > 0
                  ? "All certificates valid"
                  : "No Ingress TLS secrets"}
              </p>
            </div>
            <div className={`p-3 rounded-lg ${expiringCerts.length > 0 ? "bg-amber-50 text-amber-600" : "bg-cyan-50 text-cyan-700"}`}>
              {expiringCerts.length > 0 ? <ShieldExclamationIcon className="h-6 w-6" /> : <LockClosedIcon className="h-6 w-6" />}
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-gray-100 flex items-center justify-between text-xs text-blue-600 group-hover:underline">
            <span>View certificates</span>
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </div>
        </div>

        {/* Card 4: Resource Sentinel */}
        <div
          onClick={() => setActiveModal("resources")}
          className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm hover:shadow-md transition-shadow cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Resource Sentinel</p>
              <h3 className={`text-2xl font-bold mt-1 ${hasSpikes ? "text-amber-600" : "text-gray-900"}`}>
                {hasSpikes ? "Spike Detected" : "Stable Baseline"}
              </h3>
              <p className="text-xs text-gray-500 mt-1">
                {hasSpikes
                  ? resourceSpikes.map((s) => `${s.resource}: +${Math.round(s.ratio * 100 - 100)}%`).join(", ")
                  : `${summary.cpuUsageCores.toFixed(2)} cores, ${formatBytes(summary.memoryUsageBytes)}`}
              </p>
            </div>
            <div className={`p-3 rounded-lg ${hasSpikes ? "bg-amber-50 text-amber-600" : "bg-indigo-50 text-indigo-600"}`}>
              <CpuChipIcon className="h-6 w-6" />
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-gray-100 flex items-center justify-between text-xs text-blue-600 group-hover:underline">
            <span>Inspect resource usage</span>
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </div>
        </div>
      </div>

      {/* Unified Log Errors & Anomalies Chart */}
      <MetricChartCard
        title="Pod Log Errors & Anomaly Surges"
        subtitle="Error log counts grouped by microservice, pinpointing exactly which service caused spikes"
        iconColor="#e11d48"
        icon={<ExclamationTriangleIcon className="h-4 w-4" />}
        badge={{
          text: displayedTotalErrors > 0 ? `${displayedTotalErrors} Errors` : "Healthy",
          variant: displayedTotalErrors > 0 ? "danger" : "success"
        }}
        summaryCount={displayedTotalErrors.toLocaleString()}
        summaryLabel="errors"
        isCollapsed={errorsCollapsed}
        onCollapseChange={setErrorsCollapsed}
        hasRangeToggle={true}
        timeRange={errorsTimeRange}
        onTimeRangeChange={setErrorsTimeRange}
        metrics={[
          { id: "errors", label: "Log Errors", value: displayedTotalErrors.toLocaleString(), color: "#e11d48" }
        ]}
        activeMetric={errorsActiveMetric}
        onSelectMetric={(m) => setErrorsActiveMetric(m as any)}
        borderClassName="border-rose-100"
      >
        <div className="h-72 w-full pt-1">
          {logPoints.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={logPoints} margin={{ top: 10, right: 30, left: 10, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={35} />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || !payload.length) return null;
                    const activeEntries = payload.filter((p) => Number(p.value) > 0);
                    const sortedEntries = activeEntries.slice().sort((a, b) => Number(b.value || 0) - Number(a.value || 0));
                    const totalErrors = activeEntries.reduce((sum, p) => sum + Number(p.value || 0), 0);
                    return (
                      <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg text-xs space-y-1.5 max-w-xs">
                        <div className="font-bold text-gray-800 border-b border-gray-100 pb-1 flex justify-between">
                          <span>{label}</span>
                          <span className="text-rose-600 font-bold">{totalErrors.toLocaleString()} errors</span>
                        </div>
                        {sortedEntries.length > 0 ? (
                          <div className="space-y-1 max-h-48 overflow-y-auto">
                            {sortedEntries.map((p, idx) => (
                              <div key={idx} className="flex justify-between items-center space-x-2">
                                <span className="flex items-center truncate">
                                  <span
                                    className="w-2 h-2 rounded-full mr-1.5 flex-shrink-0"
                                    style={{ backgroundColor: p.color }}
                                  />
                                  <span className="font-medium text-gray-700 truncate">{simplifyPodName(String(p.name))}</span>
                                </span>
                                <span className="font-mono font-bold text-gray-900">{Number(p.value).toLocaleString()}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-gray-400">0 errors reported</div>
                        )}
                      </div>
                    );
                  }}
                />
                {(detectedLogPods.length > 0 ? detectedLogPods : ["totalErrors"]).map((pod, idx) => (
                  <Bar
                    key={pod}
                    dataKey={pod}
                    name={pod === "totalErrors" ? "Errors" : simplifyPodName(pod)}
                    stackId="errors"
                    fill={POD_COLORS[idx % POD_COLORS.length]}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-full text-xs text-gray-400">
              No error logs recorded across pods in the selected time window.
            </div>
          )}
        </div>
      </MetricChartCard>

      {/* Service Latency & Response Times Chart */}
      <MetricChartCard
        title="Service Response Latency & Ping"
        subtitle="Ingress round-trip response latency per microservice tracked from Traefik"
        iconColor="#0284c7"
        icon={<ClockIcon className="h-4 w-4" />}
        badge={{
          text: avgClusterLatency > 500 ? "High Latency" : "Normal",
          variant: avgClusterLatency > 500 ? "warning" : "success"
        }}
        summaryCount={`${avgClusterLatency.toFixed(1)} ms`}
        summaryLabel="avg latency"
        isCollapsed={latencyCollapsed}
        onCollapseChange={setLatencyCollapsed}
        hasRangeToggle={true}
        timeRange={latencyTimeRange}
        onTimeRangeChange={setLatencyTimeRange}
        metrics={[
          { id: "latency", label: "Avg Latency", value: `${avgClusterLatency.toFixed(1)} ms`, color: "#0284c7" }
        ]}
        activeMetric={latencyActiveMetric}
        onSelectMetric={(m) => setLatencyActiveMetric(m as any)}
        borderClassName="border-sky-100"
      >
        <div className="h-64 w-full pt-1">
          {hasAnyRecordedLatency ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={latencyPoints} margin={{ top: 10, right: 30, left: 10, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  width={50}
                  tickFormatter={(val: number) => {
                    if (val >= 1000) {
                      return `${(val / 1000).toFixed(1)}s`;
                    }
                    return `${Math.round(val)}ms`;
                  }}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || !payload.length) return null;
                    const activeEntries = payload.filter((p) => Number(p.value) > 0);
                    const sortedEntries = activeEntries.slice().sort((a, b) => Number(b.value || 0) - Number(a.value || 0));
                    return (
                      <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg text-xs space-y-1.5 max-w-xs">
                        <div className="font-bold text-gray-800 border-b border-gray-100 pb-1 flex justify-between">
                          <span>{label}</span>
                          <span className="text-blue-600 font-bold">Response Times</span>
                        </div>
                        {sortedEntries.length > 0 ? (
                          <div className="space-y-1 max-h-48 overflow-y-auto">
                            {sortedEntries.map((p, idx) => (
                              <div key={idx} className="flex justify-between items-center space-x-2">
                                <span className="flex items-center truncate">
                                  <span
                                    className="w-2 h-2 rounded-full mr-1.5 flex-shrink-0"
                                    style={{ backgroundColor: p.color }}
                                  />
                                  <span className="font-medium text-gray-700 truncate">{String(p.name)}</span>
                                </span>
                                <span className="font-mono font-bold text-gray-900">{Number(p.value).toFixed(1)} ms</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-gray-400">0 ms recorded</div>
                        )}
                      </div>
                    );
                  }}
                />
                {activeLatencyServices.length > 0 ? (
                  activeLatencyServices.map((svc, idx) => (
                    <Line
                      key={svc}
                      type="monotone"
                      dataKey={svc}
                      name={simplifyPodName(svc)}
                      stroke={POD_COLORS[idx % POD_COLORS.length]}
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4 }}
                    />
                  ))
                ) : (
                  <Line
                    type="monotone"
                    dataKey="avgLatency"
                    name="Average Latency"
                    stroke="#0284c7"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center p-6 space-y-2">
              <ClockIcon className="h-8 w-8 text-gray-300" />
              <p className="text-xs font-semibold text-gray-600">
                {latencyTimeRange === "30d"
                  ? "No historical response latency recorded in cold storage"
                  : "No active HTTP response latency recorded in the last 24 hours"}
              </p>
              <p className="text-[11px] text-gray-400 max-w-md">
                {latencyTimeRange === "30d" ? (
                  <>
                    Historical Parquet files in S3 were created before latency tracking was introduced, or services were idle. Click{" "}
                    <span className="font-semibold text-rose-600">&quot;Clear Historic Data&quot;</span> in the header to re-extract cold storage partitions with daily service latency metrics.
                  </>
                ) : (
                  "Workloads have not received external HTTP ingress requests during this period, or all traffic is internal."
                )}
              </p>
            </div>
          )}
        </div>
      </MetricChartCard>

      {/* Cluster External Network Egress (NetObserv eBPF) */}
      <MetricChartCard
        title="Cluster External Network Egress"
        subtitle="Outbound network byte transfer from cluster pods to internet and external services"
        iconColor="#6366f1"
        icon={<GlobeAltIcon className="h-4 w-4" />}
        badge={{ text: "NetObserv eBPF", variant: "info" }}
        summaryCount={formatBytes(totalEgressBytes)}
        summaryLabel="total egress"
        isCollapsed={egressCollapsed}
        onCollapseChange={setEgressCollapsed}
        hasRangeToggle={true}
        timeRange={egressTimeRange}
        onTimeRangeChange={setEgressTimeRange}
        metrics={[
          { id: "egress", label: "Total Egress", value: formatBytes(totalEgressBytes), color: "#6366f1" }
        ]}
        activeMetric={egressActiveMetric}
        onSelectMetric={(m) => setEgressActiveMetric(m as any)}
        borderClassName="border-indigo-100"
      >
        <div className="h-64 w-full pt-1">
          {hasAnyRecordedEgress ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={egressPoints} margin={{ top: 10, right: 30, left: 10, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  width={55}
                  tickFormatter={(val: number) => {
                    if (val === 0) return "0 B";
                    const mb = val / (1024 * 1024);
                    if (mb < 1) {
                      const kb = val / 1024;
                      return `${kb.toFixed(0)} KB`;
                    }
                    if (mb < 1024) return `${mb.toFixed(0)} MB`;
                    return `${(mb / 1024).toFixed(1)} GB`;
                  }}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || !payload.length) return null;
                    const activeEntries = payload.filter((p) => Number(p.value) > 0);
                    const sortedEntries = activeEntries.slice().sort((a, b) => Number(b.value || 0) - Number(a.value || 0));
                    const totalBytes = activeEntries.reduce((sum, p) => sum + Number(p.value || 0), 0);
                    return (
                      <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg text-xs space-y-1.5 max-w-xs">
                        <div className="font-bold text-gray-800 border-b border-gray-100 pb-1 flex justify-between">
                          <span>{label}</span>
                          <span className="text-emerald-700 font-bold">{formatBytes(totalBytes)}</span>
                        </div>
                        {sortedEntries.length > 0 ? (
                          <div className="space-y-1 max-h-48 overflow-y-auto">
                            {sortedEntries.map((p, idx) => (
                              <div key={idx} className="flex justify-between items-center space-x-2">
                                <span className="flex items-center truncate">
                                  <span
                                    className="w-2 h-2 rounded-full mr-1.5 flex-shrink-0"
                                    style={{ backgroundColor: p.color }}
                                  />
                                  <span className="font-medium text-gray-700 truncate">{String(p.name)}</span>
                                </span>
                                <span className="font-mono font-bold text-gray-900">{formatBytes(Number(p.value))}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-gray-400">0 B egress</div>
                        )}
                      </div>
                    );
                  }}
                />
                {activeEgressWorkloads.length > 0 ? (
                  activeEgressWorkloads.map((w, idx) => (
                    <Bar
                      key={w}
                      dataKey={w}
                      name={simplifyPodName(w)}
                      stackId="egress"
                      fill={POD_COLORS[idx % POD_COLORS.length]}
                    />
                  ))
                ) : (
                  <Bar dataKey="totalEgressBytes" name="External Egress" fill="#0284c7" radius={[4, 4, 0, 0]} />
                )}
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center p-6 space-y-2">
              <GlobeAltIcon className="h-8 w-8 text-gray-300" />
              <p className="text-xs font-semibold text-gray-600">
                {egressTimeRange === "30d"
                  ? "No historical external egress recorded in cold storage"
                  : "No external egress traffic detected in the last 24 hours"}
              </p>
              <p className="text-[11px] text-gray-400 max-w-md">
                {egressTimeRange === "30d" ? (
                  <>
                    Daily Parquet archives currently in S3 do not have egress data. Click{" "}
                    <span className="font-semibold text-rose-600">&quot;Clear Historic Data&quot;</span> in the header to re-archive cold storage partitions with NetObserv eBPF egress metrics.
                  </>
                ) : (
                  "Workloads have not transmitted data outside the cluster CIDRs during this window."
                )}
              </p>
            </div>
          )}
        </div>
      </MetricChartCard>

      {/* Vulnerability Evolution (Only displayed when real historical data exists) */}
      {dailyHistory.length > 0 && (
        <MetricChartCard
          title="Container Security Vulnerabilities (Recorded History)"
          subtitle="Historical evolution of Critical, High, Medium, and Low security vulnerabilities over daily scans"
          iconColor="#e11d48"
          icon={<ShieldExclamationIcon className="h-4 w-4" />}
          badge={{
            text: vulns.critical > 0 ? `${vulns.critical} Critical` : "No Critical",
            variant: vulns.critical > 0 ? "danger" : "success"
          }}
          summaryCount={totalVulns.toLocaleString()}
          summaryLabel="vulnerabilities"
          isCollapsed={vulnsCollapsed}
          onCollapseChange={setVulnsCollapsed}
          hasRangeToggle={false}
          metrics={[
            { id: "all", label: "Total", value: totalVulns, color: "#475569" },
            { id: "critical", label: "Critical", value: vulns.critical, color: "#dc2626" },
            { id: "high", label: "High", value: vulns.high, color: "#ea580c" },
            { id: "medium", label: "Medium", value: vulns.medium, color: "#ca8a04" },
            { id: "low", label: "Low", value: vulns.low, color: "#2563eb" }
          ]}
          activeMetric={vulnsActiveMetric}
          onSelectMetric={(m) => setVulnsActiveMetric(m as any)}
          borderClassName="border-rose-100"
        >
          <div className="h-60 w-full pt-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyVulnsData} margin={{ top: 10, right: 30, left: 10, bottom: 10 }}>
                <defs>
                  <linearGradient id="critGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#e11d48" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#e11d48" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="highGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f97316" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#f97316" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={35} />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || !payload.length) return null;
                    const sorted = payload.slice().sort((a, b) => Number(b.value || 0) - Number(a.value || 0));
                    const total = payload.reduce((sum, p) => sum + Number(p.value || 0), 0);
                    return (
                      <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg text-xs space-y-1.5 max-w-xs">
                        <div className="font-bold text-gray-800 border-b border-gray-100 pb-1 flex justify-between">
                          <span>{label}</span>
                          <span className="text-rose-600 font-bold">{total.toLocaleString()} CVEs</span>
                        </div>
                        <div className="space-y-1">
                          {sorted.map((p, idx) => (
                            <div key={idx} className="flex justify-between items-center space-x-2">
                              <span className="flex items-center">
                                <span className="w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: p.color }} />
                                <span className="font-medium text-gray-700">{p.name}</span>
                              </span>
                              <span className="font-mono font-bold text-gray-900">{Number(p.value).toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  }}
                />
                {(vulnsActiveMetric === "all" || vulnsActiveMetric === "critical") && (
                  <Area
                    type="monotone"
                    dataKey="critical"
                    name="Critical CVEs"
                    stroke="#e11d48"
                    fillOpacity={1}
                    fill="url(#critGrad)"
                  />
                )}
                {(vulnsActiveMetric === "all" || vulnsActiveMetric === "high") && (
                  <Area
                    type="monotone"
                    dataKey="high"
                    name="High CVEs"
                    stroke="#f97316"
                    fillOpacity={1}
                    fill="url(#highGrad)"
                  />
                )}
                {(vulnsActiveMetric === "all" || vulnsActiveMetric === "medium") && (
                  <Area
                    type="monotone"
                    dataKey="medium"
                    name="Medium CVEs"
                    stroke="#ca8a04"
                    fillOpacity={0.3}
                    fill="#fef08a"
                  />
                )}
                {(vulnsActiveMetric === "all" || vulnsActiveMetric === "low") && (
                  <Area
                    type="monotone"
                    dataKey="low"
                    name="Low CVEs"
                    stroke="#2563eb"
                    fillOpacity={0.3}
                    fill="#bfdbfe"
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </MetricChartCard>
      )}

      {/* ============================================================ */}
      {/* --- VISUAL GROUP: JUPYTERLAB USER SESSIONS --- */}
      {/* ============================================================ */}
      {jupyterSessions.length === 0 && jupyterPoints.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-xl p-5 flex items-center justify-between shadow-2xs">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-gray-100 rounded-lg text-gray-400">
              <CommandLineIcon className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-xs font-semibold text-gray-700">No Active JupyterLab Sessions</h4>
              <p className="text-[11px] text-gray-400 mt-0.5">
                No interactive worker pods (jupyter-*-worker) currently running in this namespace.
              </p>
            </div>
          </div>
          <span className="text-xs px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-medium">
            Idle
          </span>
        </div>
      ) : (
        <MetricChartCard
          title="JupyterLab User Sessions (JupyterHub)"
          subtitle="Interactive computing environments spawned by users inside workspace namespace"
          iconColor="#4f46e5"
          icon={<CommandLineIcon className="h-4 w-4" />}
          badge={{
            text: displayJupyterSessions > 0
              ? `${displayJupyterSessions} ${jupyterTimeRange === "24h" && jupyterSessions.length > 0 ? "Active" : "Recorded"} ${displayJupyterSessions === 1 ? "Session" : "Sessions"}`
              : "Idle",
            variant: displayJupyterSessions > 0 ? "success" : "neutral"
          }}
          summaryCount={displayJupyterSessions}
          summaryLabel="sessions"
          isCollapsed={jupyterCollapsed}
          onCollapseChange={setJupyterCollapsed}
          hasRangeToggle={true}
          timeRange={jupyterTimeRange}
          onTimeRangeChange={setJupyterTimeRange}
          metrics={[
            { id: "sessions", label: "Sessions", value: displayJupyterSessions, color: "#4f46e5" },
            { id: "cpu", label: "CPU (Alloc / Used)", value: displayJupyterCpuText, color: "#0284c7" },
            { id: "mem", label: "RAM (Alloc / Used)", value: displayJupyterMemText, color: "#7c3aed" },
            { id: "all", label: "Reserved & Used", value: "Side-by-Side", color: "#6366f1" }
          ]}
          activeMetric={jupyterMetricMode}
          onSelectMetric={(m) => setJupyterMetricMode(m as any)}
          borderClassName="border-indigo-100"
          bottomContent={
            <div className="bg-white rounded-lg border border-gray-200 shadow-2xs overflow-hidden pt-1 space-y-2">
              <div className="flex justify-between items-center border-b border-gray-100 pb-1.5 px-3 pt-2">
                <div className="flex items-center space-x-2">
                  <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">User Notebook Sessions</h4>
                  <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    jupyterTimeRange === "30d" ? "bg-purple-100 text-purple-800 border border-purple-200" : "bg-blue-100 text-blue-800 border border-blue-200"
                  }`}>
                    {jupyterTimeRange === "30d" ? "30d" : "24h"}
                  </span>
                </div>
                <span className="text-[11px] text-gray-400">{displayedJupyterList.length} sessions</span>
              </div>
              {displayedJupyterList.length > 0 ? (
                <div className="overflow-x-auto max-h-80 overflow-y-auto">
                  <table className="min-w-full divide-y divide-gray-200 text-xs">
                    <thead className="bg-gray-50 font-semibold text-gray-600 uppercase sticky top-0 z-10 shadow-2xs">
                      <tr>
                        <th className="px-4 py-2.5 text-left">User / Worker Pod</th>
                        <th className="px-4 py-2.5 text-left">Status</th>
                        <th className="px-4 py-2.5 text-left">Allocated Resources</th>
                        <th className="px-4 py-2.5 text-left">Usage</th>
                        <th className="px-4 py-2.5 text-left">Image Version</th>
                        <th className="px-4 py-2.5 text-left">Session Duration / Uptime</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white">
                      {displayedJupyterList.map((session: any, idx: number) => {
                        const username = session.jupyter_user || session.pod.replace(/^jupyter-(.+?)(?:-worker)?$/, "$1");
                        const memReq = formatResourceMemory(session.memory_request);
                        const memLim = formatResourceMemory(session.memory_limit);
                        const memText = session.memory_request || session.memory_limit
                          ? `${memReq} / ${memLim}`
                          : "Default";
                        const cpuText = session.cpu_request || session.cpu_limit
                          ? `${session.cpu_request || "0"} / ${session.cpu_limit || "unlimited"}`
                          : "Default";
                        const gpuText = session.gpu_limit && session.gpu_limit !== "0" ? ` • ${session.gpu_limit} GPU` : "";

                        const isRunning = session.status === "Running";
                        const statusBg = isRunning
                          ? "bg-emerald-100 text-emerald-800"
                          : session.status === "Completed"
                          ? "bg-blue-100 text-blue-800"
                          : "bg-gray-100 text-gray-800";

                        return (
                          <tr key={idx} className="hover:bg-gray-50 transition-colors">
                            <td className="px-4 py-2.5">
                              <span className="font-bold text-indigo-900 block">{username}</span>
                              <span className="text-[11px] font-mono text-gray-400 truncate max-w-xs block" title={session.pod}>
                                {session.pod}
                              </span>
                              {session.startedAt && (
                                <span className="text-[10px] text-gray-500 block">
                                  Started: {new Date(session.startedAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${statusBg}`}
                              >
                                {session.status}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-gray-700">
                              <div>CPU: {cpuText}</div>
                              <div>RAM: {memText}{gpuText}</div>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-gray-700">
                              <div>{(session.cpu_usage_cores || 0).toFixed(2)} cores</div>
                              <div>{formatBytes(session.memory_usage_bytes || 0)}</div>
                            </td>
                            <td className="px-4 py-2.5 text-gray-600 font-mono text-[11px] max-w-xs truncate" title={session.image_version || "default"}>
                              {session.image_version ? session.image_version.split("/").pop() : "default"}
                            </td>
                            <td className="px-4 py-2.5 font-medium">
                              {session.uptime_seconds > 0 ? (
                                <div>
                                  <span className={isRunning ? "text-emerald-700 font-semibold" : "text-gray-700 font-medium"}>
                                    {formatUptime(session.uptime_seconds)}
                                  </span>
                                  <span className={`text-[10px] block ${isRunning ? "text-emerald-500 font-medium" : "text-gray-400"}`}>
                                    {isRunning ? "(Running)" : "(Duration)"}
                                  </span>
                                </div>
                              ) : session.startedAt ? (
                                <span className="text-gray-500 text-[11px]">Completed</span>
                              ) : (
                                "-"
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-gray-400 py-6 text-center">
                  No interactive user notebook sessions recorded in the {jupyterTimeRange === "30d" ? "past 30 days" : "last 24 hours"}.
                </p>
              )}
            </div>
          }
                        >
                        {jupyterPoints.length > 0 && (
            <div className="h-44 w-full pt-1">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={jupyterPoints} margin={{ top: 5, right: 30, left: 10, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                  <YAxis
                    allowDecimals={jupyterMetricMode !== "sessions"}
                    tick={{ fontSize: 11 }}
                    width={35}
                    unit={jupyterMetricMode === "mem" ? "G" : jupyterMetricMode === "cpu" ? "c" : ""}
                  />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (!active || !payload || !payload.length) return null;
                      const pt = payload[0]?.payload;
                      const cpuUsageText = pt.cpuUsage && pt.cpuUsage > 0 ? `${pt.cpuUsage.toFixed(2)} cores` : "0.00 cores";
                      const cpuLimitText = pt.cpuLimit && pt.cpuLimit > 0 ? `${pt.cpuLimit.toFixed(1)} cores` : "N/A";
                      const memUsageText = pt.memUsageGb && pt.memUsageGb > 0 ? `${pt.memUsageGb.toFixed(2)} GB` : "0.00 GB";
                      const memLimitText = pt.memLimitGb && pt.memLimitGb > 0 ? `${pt.memLimitGb.toFixed(1)} GB` : "N/A";
                      return (
                        <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg text-xs space-y-1">
                          <p className="font-bold text-gray-900 border-b border-gray-100 pb-1">{label} ({pt.date})</p>
                          <div className="flex justify-between space-x-3 text-indigo-700">
                            <span>Active Sessions:</span>
                            <span className="font-bold">{pt.sessions}</span>
                          </div>
                          <div className="flex justify-between space-x-3 text-blue-700">
                            <span>CPU (Usage / Limit):</span>
                            <span className="font-bold">
                              {cpuUsageText} / {cpuLimitText}
                            </span>
                          </div>
                          <div className="flex justify-between space-x-3 text-purple-700">
                            <span>RAM (Usage / Limit):</span>
                            <span className="font-bold">
                              {memUsageText} / {memLimitText}
                            </span>
                          </div>
                          {pt.gpus > 0 && (
                            <div className="flex justify-between space-x-3 text-emerald-700">
                              <span>GPUs:</span>
                              <span className="font-bold">{pt.gpus} GPU</span>
                            </div>
                          )}
                          <div className="flex justify-between space-x-3 text-gray-500 pt-1 border-t border-gray-100">
                            <span>Active Users:</span>
                            <span className="font-bold">{pt.usersCount}</span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
                  {jupyterMetricMode === "sessions" && (
                    <Bar dataKey="sessions" name="Sessions" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  )}
                  {jupyterMetricMode === "cpu" && (
                    <>
                      <Bar dataKey="cpuUsage" name="CPU Usage (Cores)" fill="#0284c7" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="cpuLimit" name="CPU Limit (Cores)" fill="#93c5fd" radius={[4, 4, 0, 0]} />
                    </>
                  )}
                  {jupyterMetricMode === "mem" && (
                    <>
                      <Bar dataKey="memUsageGb" name="RAM Usage (GB)" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="memLimitGb" name="RAM Limit (GB)" fill="#c4b5fd" radius={[4, 4, 0, 0]} />
                    </>
                  )}
                  {jupyterMetricMode === "all" && (
                    <>
                      <Bar dataKey="cpuUsage" name="CPU Usage (Cores)" fill="#0284c7" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="cpuLimit" name="CPU Limit (Cores)" fill="#93c5fd" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="memUsageGb" name="RAM Usage (GB)" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="memLimitGb" name="RAM Limit (GB)" fill="#c4b5fd" radius={[4, 4, 0, 0]} />
                    </>
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </MetricChartCard>
      )}

      {/* Argo Workflows Tracking */}
      {(workflows.total > 0 || workflows.items?.length > 0) && (
        <MetricChartCard
          title="Argo Workflows Execution & Resource Runtimes"
          subtitle="Batch workflow and processing pipeline executions, lifecycle status, and cumulative CPU/RAM runtimes"
          iconColor="#0284c7"
          icon={<CommandLineIcon className="h-4 w-4" />}
          badge={{
            text: workflows.running > 0 ? `${workflows.running} Running` : `${workflows.succeeded} Succeeded`,
            variant: workflows.failed > 0 ? "warning" : "success"
          }}
          summaryCount={workflows.total.toLocaleString()}
          summaryLabel="executions"
          isCollapsed={workflowsCollapsed}
          onCollapseChange={setWorkflowsCollapsed}
          hasRangeToggle={true}
          timeRange={workflowsTimeRange}
          onTimeRangeChange={setWorkflowsTimeRange}
          metrics={[
            { id: "all", label: "Total", value: workflows.total, color: "#475569" },
            { id: "succeeded", label: "Succeeded", value: workflows.succeeded, color: "#10b981" },
            { id: "running", label: "Running", value: workflows.running, color: "#0284c7" },
            { id: "failed", label: "Failed", value: workflows.failed, color: "#ef4444" },
            { id: "cpu", label: "CPU Time", value: `${(workflows.totalCpuDurationSeconds / 3600).toFixed(1)} Core-Hrs`, color: "#0284c7" },
            { id: "mem", label: "RAM Time", value: `${(workflows.totalMemoryDurationBytes / (1024 * 1024 * 1024 * 3600)).toFixed(1)} GB-Hrs`, color: "#8b5cf6" }
          ]}
          activeMetric={workflowsActiveMetric}
          onSelectMetric={(m) => setWorkflowsActiveMetric(m as any)}
          borderClassName="border-sky-100"
          bottomContent={
            workflows.items?.length > 0 ? (
              <div className="bg-white rounded-lg border border-gray-200 shadow-2xs overflow-hidden pt-1">
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200 text-xs">
                    <thead className="bg-gray-50 font-semibold text-gray-600 uppercase">
                      <tr>
                        <th className="px-4 py-2.5 text-left">Workflow Execution</th>
                        <th className="px-4 py-2.5 text-left">Creator</th>
                        <th className="px-4 py-2.5 text-left">Status</th>
                        <th className="px-4 py-2.5 text-left">Progress</th>
                        <th className="px-4 py-2.5 text-left">Duration</th>
                        <th className="px-4 py-2.5 text-left">CPU Runtime</th>
                        <th className="px-4 py-2.5 text-left">RAM Runtime</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white">
                      {workflows.items
                        .filter(wf => {
                          if (workflowsActiveMetric === "succeeded") return wf.phase === "Succeeded";
                          if (workflowsActiveMetric === "running") return wf.phase === "Running";
                          if (workflowsActiveMetric === "failed") return wf.phase === "Failed" || wf.phase === "Error";
                          return true;
                        })
                        .map((wf, idx) => {
                          const statusBg =
                            wf.phase === "Succeeded"
                              ? "bg-emerald-100 text-emerald-800"
                              : wf.phase === "Running"
                              ? "bg-sky-100 text-sky-800"
                              : wf.phase === "Failed" || wf.phase === "Error"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-gray-100 text-gray-800";

                          return (
                            <tr key={idx} className="hover:bg-gray-50 transition-colors">
                              <td className="px-4 py-2.5">
                                <span className="font-bold text-gray-900 block truncate max-w-xs font-mono text-[11px]" title={wf.name}>
                                  {wf.name}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 font-medium text-gray-700">
                                {wf.user}
                              </td>
                              <td className="px-4 py-2.5">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${statusBg}`}>
                                  {wf.phase}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-gray-600">
                                {wf.progress}
                              </td>
                              <td className="px-4 py-2.5 text-gray-600 font-medium">
                                {formatUptime(wf.durationSeconds)}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-gray-700">
                                {wf.cpuDurationSeconds > 0 ? `${wf.cpuDurationSeconds.toFixed(1)}s` : "-"}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-gray-700">
                                {wf.memoryDurationBytes > 0 ? `${formatBytes(wf.memoryDurationBytes)}·s` : "-"}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null
          }
        >
          {/* 24h and 30d Timeline Evolution Chart */}
          <div className="h-64 w-full pt-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={workflowPoints} margin={{ top: 10, right: 30, left: 10, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={35} />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || !payload.length) return null;
                    const activeEntries = payload.filter((p) => Number(p.value) > 0);
                    const sortedEntries = activeEntries.slice().sort((a, b) => Number(b.value || 0) - Number(a.value || 0));
                    const totalExecs = payload.reduce((sum, p) => sum + Number(p.value || 0), 0);
                    return (
                      <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg text-xs space-y-1.5 max-w-xs">
                        <div className="font-bold text-gray-800 border-b border-gray-100 pb-1 flex justify-between">
                          <span>{label}</span>
                          <span className="text-sky-700 font-bold">{totalExecs} Executions</span>
                        </div>
                        {sortedEntries.length > 0 ? (
                          <div className="space-y-1 max-h-48 overflow-y-auto">
                            {sortedEntries.map((p, idx) => (
                              <div key={idx} className="flex justify-between items-center space-x-2">
                                <span className="flex items-center">
                                  <span className="w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: p.color }} />
                                  <span className="font-medium text-gray-700">{p.name}</span>
                                </span>
                                <span className="font-mono font-bold text-gray-900">{Number(p.value)}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-gray-400">0 workflows executed</div>
                        )}
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
                {(workflowsActiveMetric === "all" || workflowsActiveMetric === "succeeded") && (
                  <Bar dataKey="succeeded" name="Succeeded" stackId={workflowsActiveMetric === "all" ? "a" : undefined} fill="#10b981" />
                )}
                {(workflowsActiveMetric === "all" || workflowsActiveMetric === "running") && (
                  <Bar dataKey="running" name="Running" stackId={workflowsActiveMetric === "all" ? "a" : undefined} fill="#0284c7" />
                )}
                {(workflowsActiveMetric === "all" || workflowsActiveMetric === "failed") && (
                  <Bar dataKey="failed" name="Failed" stackId={workflowsActiveMetric === "all" ? "a" : undefined} fill="#ef4444" radius={[4, 4, 0, 0]} />
                )}
                {workflowsActiveMetric === "cpu" && (
                  <Bar dataKey="cpuDurationSeconds" name="CPU Runtime (sec)" fill="#0284c7" radius={[4, 4, 0, 0]} />
                )}
                {workflowsActiveMetric === "mem" && (
                  <Bar dataKey="memoryDurationBytes" name="RAM Runtime (bytes)" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </MetricChartCard>
      )}

      {/* --- POPUP MODAL 1: WORKLOAD FLEET INVENTORY & HEALTH --- */}
      {activeModal === "pods" && (
        <Modal title="Workload Fleet Inventory & Health" onHide={() => setActiveModal(null)}>
          <div className="p-4 max-h-[75vh] overflow-y-auto space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-md">
                <p className="text-xs text-blue-700 font-semibold uppercase">Total Fleet Size</p>
                <p className="text-xl font-bold text-[#004170] mt-1">{items.length} Containers</p>
              </div>
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md">
                <p className="text-xs text-emerald-700 font-semibold uppercase">Running &amp; Active</p>
                <p className="text-xl font-bold text-emerald-800 mt-1">{summary.runningPods} Operational</p>
              </div>
              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-md">
                <p className="text-xs text-indigo-700 font-semibold uppercase">Readiness Probes</p>
                <p className="text-xl font-bold text-indigo-900 mt-1">
                  {items.filter((i) => i.is_ready !== false).length} / {items.length} Passing
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-sm">
                <thead className="bg-gray-50 text-gray-600 font-semibold text-xs uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3 text-left">Workload / Container</th>
                    <th className="px-4 py-3 text-left">Active Image Version</th>
                    <th className="px-4 py-3 text-left">Pod Status</th>
                    <th className="px-4 py-3 text-left">Health Probes</th>
                    <th className="px-4 py-3 text-left">External Egress</th>
                    <th className="px-4 py-3 text-left">Uptime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {items.map((item, idx) => (
                    <tr key={`${item.pod}-${item.container}-${idx}`} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-900 truncate max-w-[220px]" title={item.pod}>
                          {simplifyPodName(item.pod)}
                        </div>
                        <div className="text-xs text-gray-400 font-mono flex items-center gap-1.5 mt-0.5">
                          {/eoapi-(?:ro|rw)-/i.test(item.pod) && (
                            <span className="text-[10px] bg-slate-100 text-slate-600 px-1 rounded font-medium">
                              {item.pod.includes("-ro-") ? "read-only" : "read-write"}
                            </span>
                          )}
                          <span>{item.container}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {item.image_version && item.image_version !== "unknown" ? (
                          <span
                            className="text-xs font-mono text-gray-700 bg-gray-100 px-2 py-0.5 rounded truncate max-w-[200px] block"
                            title={item.image_version}
                          >
                            {item.image_version.split("/").pop()}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">N/A</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                            item.status === "Running"
                              ? "bg-green-100 text-green-800"
                              : item.status === "Succeeded" || item.status === "Completed"
                              ? "bg-blue-100 text-blue-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {item.is_ready !== false ? (
                          <span className="inline-flex items-center text-emerald-700 font-semibold">
                            <span className="w-2 h-2 mr-1.5 bg-emerald-500 rounded-full" />
                            Ready
                          </span>
                        ) : (
                          <span className="inline-flex items-center text-amber-700 font-semibold">
                            <span className="w-2 h-2 mr-1.5 bg-amber-500 rounded-full" />
                            Unready
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-mono">
                        {item.egress_bytes && item.egress_bytes > 0 ? (
                          <span className="text-emerald-700 font-semibold">{formatBytes(item.egress_bytes)}</span>
                        ) : (
                          <span className="text-gray-400">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-600 text-xs">
                        <div className="flex items-center">
                          <ClockIcon className="h-4 w-4 mr-1 text-gray-400" />
                          {formatUptime(item.uptime_seconds)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Modal>
      )}

      {/* --- POPUP MODAL 2: CRASH SENTINEL & INCIDENT DIAGNOSTICS --- */}
      {activeModal === "crashes" && (
        <Modal title="Crash Sentinel &amp; Incident Diagnostics" onHide={() => setActiveModal(null)}>
          <div className="p-4 max-h-[75vh] overflow-y-auto space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-md">
                <p className="text-xs text-rose-700 font-semibold uppercase">Active Failures</p>
                <p className="text-xl font-bold text-rose-900 mt-1">{failingPods.length} Workloads</p>
              </div>
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-md">
                <p className="text-xs text-amber-700 font-semibold uppercase">CrashLoopBackOff</p>
                <p className="text-xl font-bold text-amber-900 mt-1">{crashLoopingPods.length} Workloads</p>
              </div>
              <div className="p-3 bg-gray-50 border border-gray-200 rounded-md">
                <p className="text-xs text-gray-600 font-semibold uppercase">Total Lifetime Restarts</p>
                <p className="text-xl font-bold text-gray-900 mt-1">{summary.totalRestarts} Restarts</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-sm">
                <thead className="bg-gray-50 text-gray-600 font-semibold text-xs uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3 text-left">Workload / Container</th>
                    <th className="px-4 py-3 text-left">Crash Status</th>
                    <th className="px-4 py-3 text-left">Restarts</th>
                    <th className="px-4 py-3 text-left">Last Incident / Termination</th>
                    <th className="px-4 py-3 text-left">Log Error Volume</th>
                    <th className="px-4 py-3 text-left">Diagnostic &amp; Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {items.map((item, idx) => {
                    const isCrash = item.is_crashloop;
                    const isFailing = item.is_failing;
                    const isRecentRestart =
                      item.restart_count > 0 &&
                      (!item.last_restart_time ||
                        Date.now() - new Date(item.last_restart_time).getTime() < 24 * 3600 * 1000);

                    return (
                      <tr key={`crash-${item.pod}-${item.container}-${idx}`} className="hover:bg-gray-50 transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-medium text-gray-900 truncate max-w-[200px]" title={item.pod}>
                            {simplifyPodName(item.pod)}
                          </div>
                          <div className="text-xs text-gray-400 font-mono">{item.container}</div>
                        </td>
                        <td className="px-4 py-3">
                          {isCrash ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 animate-pulse whitespace-nowrap">
                              CrashLoopBackOff
                            </span>
                          ) : isFailing ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 whitespace-nowrap">
                              Failing / Degraded
                            </span>
                          ) : isRecentRestart ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 whitespace-nowrap">
                              Recovered
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 whitespace-nowrap">
                              Stable
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">
                          <span className={item.restart_count > 0 ? "font-bold text-amber-600" : "text-gray-500"}>
                            {item.restart_count}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-gray-500 font-mono">
                          {item.last_restart_time
                            ? (() => {
                                const d = new Date(item.last_restart_time);
                                return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
                              })()
                            : "No recent crashes"}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">
                          {item.error_count > 0 ? (
                            <span className="font-bold text-rose-600">{item.error_count.toLocaleString()} errors</span>
                          ) : (
                            <span className="text-gray-400">0 errors</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {isCrash ? (
                            <span className="text-rose-700 font-medium">Inspect pod crash logs &amp; restart policy</span>
                          ) : isFailing ? (
                            <span className="text-rose-700 font-medium">Verify container startup probes &amp; config</span>
                          ) : item.restart_count > 5 ? (
                            <span className="text-amber-700 font-medium">Frequent restarts: check memory limits (OOM)</span>
                          ) : (
                            <span className="text-emerald-700">Operating normally within SLO</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </Modal>
      )}

      {/* --- POPUP MODAL 2: INGRESS TLS CERTIFICATES --- */}
      {activeModal === "certs" && (
        <Modal title="Ingress SSL/TLS Certificates Health" onHide={() => setActiveModal(null)}>
          <div className="p-4 max-h-[75vh] overflow-y-auto">
            <div className="mb-4 text-xs text-gray-500">
              Monitoring expiration dates for all {certificates.length} Ingress TLS certificates in this namespace.
            </div>
            {certificates.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead className="bg-gray-50 text-gray-600 font-semibold text-xs uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3 text-left">Secret Name</th>
                      <th className="px-4 py-3 text-left">Domain / Subject</th>
                      <th className="px-4 py-3 text-left">Valid Until</th>
                      <th className="px-4 py-3 text-left">Days Remaining</th>
                      <th className="px-4 py-3 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white">
                    {certificates.map((cert) => (
                      <tr key={cert.name} className="hover:bg-gray-50 transition-colors">
                        <td className="px-4 py-3 font-medium text-gray-900 font-mono text-xs">{cert.name}</td>
                        <td className="px-4 py-3 text-xs text-gray-600 truncate max-w-[280px]" title={cert.subject}>
                          {cert.subject || "Domain TLS"}
                        </td>
                        <td className="px-4 py-3 text-xs text-gray-600">
                          {new Date(cert.validTo).toLocaleDateString(undefined, {
                            year: "numeric",
                            month: "short",
                            day: "numeric"
                          })}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold">
                          <span
                            className={
                              cert.isExpired
                                ? "text-rose-600"
                                : cert.isExpiringSoon
                                ? "text-amber-600"
                                : "text-emerald-700"
                            }
                          >
                            {cert.daysRemaining <= 0 ? "Expired" : `${cert.daysRemaining} days`}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {cert.isExpired ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800">
                              Expired
                            </span>
                          ) : cert.isExpiringSoon ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                              Expiring Soon (&lt;14d)
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                              Valid &amp; Secure
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-xs text-gray-500 py-6 text-center">
                No Ingress TLS secret objects found in this namespace.
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* --- POPUP MODAL 3: RESOURCE UTILIZATION & BASELINE --- */}
      {activeModal === "resources" && (
        <Modal title="Resource Utilization & Baseline" onHide={() => setActiveModal(null)}>
          <div className="p-4 max-h-[75vh] overflow-y-auto space-y-4">
            <div className="text-xs text-gray-500">
              Live workload CPU cores and RAM working set footprint compared to historical daily averages.
            </div>

            {hasSpikes && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-800">
                <span className="font-bold">Anomalous Spike Detected:</span>
                <ul className="list-disc ml-5 mt-1">
                  {resourceSpikes.map((s, idx) => (
                    <li key={idx}>{s.message}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                <p className="text-xs text-gray-500 font-semibold uppercase">Total CPU Usage</p>
                <h4 className="text-xl font-bold text-gray-900 mt-1">
                  {summary.cpuUsageCores.toFixed(2)} Cores
                </h4>
              </div>
              <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                <p className="text-xs text-gray-500 font-semibold uppercase">Total Memory Usage</p>
                <h4 className="text-xl font-bold text-gray-900 mt-1">
                  {formatBytes(summary.memoryUsageBytes)}
                </h4>
              </div>
            </div>

            <div className="overflow-x-auto pt-2">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50 font-semibold text-gray-600 uppercase">
                  <tr>
                    <th className="px-3 py-2 text-left">Pod</th>
                    <th className="px-3 py-2 text-left">CPU Cores</th>
                    <th className="px-3 py-2 text-left">RAM Usage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {items.map((item, idx) => (
                    <tr key={idx} className="hover:bg-gray-50">
                      <td className="px-3 py-2 font-medium text-gray-800">
                        <div>{simplifyPodName(item.pod)}</div>
                        {/eoapi-(?:ro|rw)-/i.test(item.pod) && (
                          <div className="text-[10px] text-gray-400 font-mono">
                            {item.pod.includes("-ro-") ? "read-only instance" : "read-write instance"}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-gray-600">{item.cpu_usage_cores.toFixed(2)}</td>
                      <td className="px-3 py-2 text-gray-600">{formatBytes(item.memory_usage_bytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Modal>
      )}

      {/* --- CONFIRMATION MODAL: DELETE HISTORIC DATA ON S3 --- */}
      {clearModalOpen && (
        <Modal title="Confirm Historic Telemetry Deletion" onHide={() => !clearingHistoric && setClearModalOpen(false)}>
          <div className="p-5 space-y-4">
            <div className="flex items-start space-x-3">
              <div className="p-2.5 bg-rose-100 rounded-full flex-shrink-0 text-rose-600">
                <ExclamationTriangleIcon className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-semibold text-gray-900">
                  Are you sure you want to delete historical telemetry on S3?
                </h4>
                <p className="text-sm text-gray-500">
                  This action will permanently remove all archived Parquet partition files under{" "}
                  <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded font-mono text-gray-800">
                    s3://{data?.coldStorage?.bucket || "bucket"}/telemetry/
                  </code>
                  .
                </p>
                <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-800">
                  <span className="font-semibold">Recreation Notice:</span> After deletion, the archiver will automatically re-extract fresh daily partitions for the last 30 days, replacing stale or prefilled historical states with live Kubernetes and Trivy metrics.
                </div>
              </div>
            </div>

            <div className="flex justify-end space-x-3 pt-4 border-t border-gray-200">
              <button
                type="button"
                disabled={clearingHistoric}
                onClick={() => setClearModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingHistoric}
                onClick={handleConfirmClearHistoric}
                className="inline-flex items-center px-4 py-2 text-xs font-medium text-white bg-rose-600 border border-transparent rounded-md hover:bg-rose-700 disabled:opacity-50 transition-colors shadow-sm"
              >
                {clearingHistoric ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin mr-2" />
                    Deleting &amp; Re-syncing...
                  </>
                ) : (
                  <>
                    <TrashIcon className="h-4 w-4 mr-1.5" />
                    Yes, Delete &amp; Re-sync
                  </>
                )}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* --- QUARTERLY OPERATIONS REPORT MODAL --- */}
      {reportModalOpen && (
        <Modal title="Quarterly Operations &amp; Reliability Report" onHide={() => setReportModalOpen(false)}>
          <div className="p-5 max-h-[80vh] flex flex-col space-y-4">
            {/* Top Toolbar */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-gray-200">
              <div className="flex items-center space-x-2 flex-wrap gap-2">
                <label htmlFor="quarter-select" className="text-xs font-semibold text-gray-600 uppercase">
                  Report Period:
                </label>
                <select
                  id="quarter-select"
                  value={selectedQuarter}
                  onChange={(e) => handleQuarterChange(e.target.value)}
                  className="text-xs border border-gray-300 rounded-md px-2.5 py-1.5 bg-white text-gray-800 shadow-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="Q4 2026">Q4 2026 (Oct – Dec)</option>
                  <option value="Q3 2026">Q3 2026 (Jul – Sep)</option>
                  <option value="Q2 2026">Q2 2026 (Apr – Jun)</option>
                  <option value="Q1 2026">Q1 2026 (Jan – Mar)</option>
                </select>

                <button
                  type="button"
                  onClick={() => fetchReport(selectedQuarter)}
                  disabled={reportLoading}
                  className="inline-flex items-center px-3 py-1.5 border border-transparent text-xs font-semibold rounded-md shadow-sm text-white bg-[#004170] hover:bg-[#003155] focus:outline-none transition-colors disabled:opacity-50"
                >
                  {reportLoading ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin mr-1.5" />
                      Generating...
                    </>
                  ) : (
                    <>
                      <DocumentTextIcon className="h-4 w-4 mr-1.5 text-white" />
                      Generate Report
                    </>
                  )}
                </button>

                {reportData?.metadata && (
                  <span
                    className={`text-xs px-2 py-0.5 rounded font-semibold ${
                      reportData.metadata.healthStatus === "Nominal"
                        ? "bg-emerald-100 text-emerald-800"
                        : reportData.metadata.healthStatus === "Warning"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {reportData.metadata.healthStatus} ({reportData.metadata.availabilityPercent}% SLA)
                  </span>
                )}
              </div>

              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={handleCopyToClipboard}
                  disabled={reportLoading || !reportData?.markdown}
                  className="inline-flex items-center px-3 py-1.5 border border-gray-300 shadow-sm text-xs font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none transition-colors disabled:opacity-50"
                  title="Copy formatted Markdown to clipboard ready to paste into Word or Docs"
                >
                  {copied ? (
                    <>
                      <ClipboardDocumentCheckIcon className="h-4 w-4 mr-1 text-emerald-600" />
                      <span className="text-emerald-700 font-semibold">Copied!</span>
                    </>
                  ) : (
                    <>
                      <ClipboardDocumentIcon className="h-4 w-4 mr-1 text-blue-600" />
                      <span>Copy to Clipboard</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleDownloadMarkdown}
                  disabled={reportLoading || !reportData?.markdown}
                  className="inline-flex items-center px-3 py-1.5 border border-transparent text-xs font-medium rounded-md shadow-sm text-white bg-emerald-600 hover:bg-emerald-700 focus:outline-none transition-colors disabled:opacity-50"
                  title="Download Markdown report file"
                >
                  <ArrowDownTrayIcon className="h-4 w-4 mr-1 text-white" />
                  <span>Download .md</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadHtml}
                  disabled={reportLoading || (!reportData?.html && !reportData?.markdown)}
                  className="inline-flex items-center px-3 py-1.5 border border-transparent text-xs font-medium rounded-md shadow-sm text-white bg-blue-600 hover:bg-blue-700 focus:outline-none transition-colors disabled:opacity-50"
                  title="Download self-contained HTML report with embedded charts"
                >
                  <ArrowDownTrayIcon className="h-4 w-4 mr-1 text-white" />
                  <span>Download .html</span>
                </button>
              </div>
            </div>

            {/* Report Content Preview */}
            <div className="flex-1 overflow-y-auto bg-gray-50 border border-gray-200 rounded-md p-4 max-h-[55vh]">
              {reportLoading ? (
                <div className="flex flex-col items-center justify-center py-16 space-y-2">
                  <Spinner />
                  <p className="text-xs text-gray-500">Compiling operations telemetry and generating report from cold storage...</p>
                </div>
              ) : reportData?.markdown ? (
                <pre className="text-xs font-mono text-gray-800 whitespace-pre-wrap leading-relaxed">
                  {reportData.markdown}
                </pre>
              ) : (
                <div className="text-center py-16 space-y-3">
                  <DocumentTextIcon className="h-10 w-10 text-gray-400 mx-auto" />
                  <h4 className="text-sm font-semibold text-gray-700">On-Demand Quarterly Operations Report</h4>
                  <p className="text-xs text-gray-500 max-w-sm mx-auto">
                    Select a report period above and click <span className="font-semibold text-gray-700">&quot;Generate Report&quot;</span> to extract cold Parquet metrics and generate the reliability document.
                  </p>
                  <button
                    type="button"
                    onClick={() => fetchReport(selectedQuarter)}
                    className="inline-flex items-center px-4 py-2 border border-transparent text-xs font-semibold rounded-md shadow-sm text-white bg-[#004170] hover:bg-[#003155]"
                  >
                    <DocumentTextIcon className="h-4 w-4 mr-1.5" />
                    Generate Report Now
                  </button>
                </div>
              )}
            </div>

            <div className="text-[11px] text-gray-500 italic flex justify-between items-center pt-2 border-t border-gray-100">
              <span>Tip: Click &quot;Copy to Clipboard&quot; and paste directly (Ctrl+V) into Word or Google Docs for automatic table formatting.</span>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="px-3 py-1 text-xs text-gray-600 hover:text-gray-900 font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default OperationsView;
