import React, { useEffect, useState, useCallback } from "react";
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
  const [errorRange, setErrorRange] = useState<"24h" | "30d">("24h");
  const [activeModal, setActiveModal] = useState<"pods" | "crashes" | "certs" | "resources" | "vulns" | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportData, setReportData] = useState<OperationsReportResponse | null>(null);
  const [selectedQuarter, setSelectedQuarter] = useState<string>("Q4 2026");
  const [copied, setCopied] = useState(false);
  const [rangeLoading, setRangeLoading] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearingHistoric, setClearingHistoric] = useState(false);
  const [jupyterMetricMode, setJupyterMetricMode] = useState<"sessions" | "cpu" | "mem">("sessions");

  const fetchData = useCallback(async (range = errorRange) => {
    try {
      const res = await getOperationsTelemetry(undefined, range);
      setData(res);
    } catch (err: any) {
      toast.error(err.message || "Failed to load operations telemetry");
    } finally {
      setLoading(false);
    }
  }, [errorRange]);

  useEffect(() => {
    fetchData(errorRange);
    const interval = setInterval(() => {
      fetchData(errorRange);
    }, 30000); // 30s auto-refresh
    return () => clearInterval(interval);
  }, [fetchData, errorRange]);

  const handleRangeChange = async (newRange: "24h" | "30d") => {
    if (newRange === errorRange) return;
    setErrorRange(newRange);
    setRangeLoading(true);
    try {
      await fetchData(newRange);
    } finally {
      setRangeLoading(false);
    }
  };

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
    const filename = `gitargo-operations-report-${selectedQuarter.replace(/\s+/g, "-").toLowerCase()}.md`;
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
        await fetchData(errorRange);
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

  const jupyterPoints = data?.trends?.jupyterSessions?.points || [];

  // Formatting Loki data with per-pod curves, excluding "unknown"
  const rawHourlyData = data?.trends?.hourlyLogErrors;
  const rawLogPoints = (rawHourlyData && "points" in rawHourlyData ? rawHourlyData.points : []) || [];
  const logPoints = rawLogPoints.map((pt) => {
    const cleanPt = { ...pt };
    delete cleanPt.unknown;
    return cleanPt;
  });
  const activeLogPods = ((rawHourlyData && "pods" in rawHourlyData ? rawHourlyData.pods : []) || []).filter(
    (p) => p && p !== "unknown"
  );

  // Real recorded daily history from cold storage
  const dailyHistory = (data?.trends?.dailyHistory || []).filter(
    (d) => d.activePods > 0 || d.errorCount > 0 || d.restartCount > 0 || d.vulnerabilities?.critical > 0
  );

  // Latency trends points from trends.latencyTrend or mapped from dailyHistory
  const rawLatencyPoints = (data?.trends as any)?.latencyTrend?.points || [];
  const latencyPoints = rawLatencyPoints.length > 0
    ? rawLatencyPoints
    : dailyHistory.map((d) => ({
        time: d.label,
        timestamp: (d as any).timestamp || 0,
        avgLatency: d.avgResponseTimeMs || 0
      }));
  const activeLatencyServices: string[] = ((data?.trends as any)?.latencyTrend?.services || []).filter(
    (s: string) => s && s !== "unknown"
  );
  const hasAnyRecordedLatency = latencyPoints.some((p: any) => {
    if (p.avgLatency && p.avgLatency > 0) return true;
    for (const svc of activeLatencyServices) {
      if (p[svc] && p[svc] > 0) return true;
    }
    return false;
  });

  // NetObserv eBPF external egress points
  const rawEgressPoints = (data?.trends as any)?.egressTrend?.points || [];
  const egressPoints = rawEgressPoints.length > 0
    ? rawEgressPoints
    : dailyHistory.map((d) => ({
        time: d.label,
        timestamp: (d as any).timestamp || 0,
        totalEgressBytes: (d as any).totalEgressBytes || 0
      }));
  const activeEgressWorkloads: string[] = ((data?.trends as any)?.egressTrend?.workloads || []).filter(
    (w: string) => w && w !== "unknown"
  );
  const hasAnyRecordedEgress = egressPoints.some((p: any) => {
    if (p.totalEgressBytes && p.totalEgressBytes > 0) return true;
    for (const w of activeEgressWorkloads) {
      if (p[w] && p[w] > 0) return true;
    }
    return false;
  });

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
      <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-gray-100">
          <div>
            <h2 className="text-base font-bold text-gray-900">
              Log Error Surges by Workload ({errorRange === "24h" ? "Past 24 Hours" : "Past 30 Days"})
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {errorRange === "24h"
                ? "Hourly error log counts grouped by microservice, pinpointing exactly which service caused spikes."
                : "Daily historical error log occurrences over the past 30 days extracted from Loki retention."}
            </p>
          </div>

          <div className="inline-flex rounded-md shadow-sm">
            <button
              onClick={() => handleRangeChange("24h")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-l-md border ${
                errorRange === "24h"
                  ? "bg-[#004170] text-white border-[#004170]"
                  : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
              }`}
            >
              Past 24 Hours (Hourly)
            </button>
            <button
              onClick={() => handleRangeChange("30d")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-r-md border-t border-r border-b ${
                errorRange === "30d"
                  ? "bg-[#004170] text-white border-[#004170]"
                  : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
              }`}
            >
              Past 30 Days (Daily)
            </button>
          </div>
        </div>

        <div className="relative h-72 w-full">
          {rangeLoading && (
            <div className="absolute inset-0 bg-white/70 backdrop-blur-sm z-10 flex flex-col items-center justify-center space-y-2">
              <Spinner />
              <span className="text-xs text-gray-500 font-medium">
                Loading {errorRange === "24h" ? "hourly" : "30-day"} error trends...
              </span>
            </div>
          )}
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
                    const totalErrors = activeEntries.reduce((sum, p) => sum + Number(p.value || 0), 0);
                    return (
                      <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg text-xs space-y-1.5 max-w-xs">
                        <div className="font-bold text-gray-800 border-b border-gray-100 pb-1 flex justify-between">
                          <span>{label}</span>
                          <span className="text-rose-600 font-bold">{totalErrors.toLocaleString()} errors</span>
                        </div>
                        {activeEntries.length > 0 ? (
                          <div className="space-y-1 max-h-48 overflow-y-auto">
                            {activeEntries.map((p, idx) => (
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
                {activeLogPods.length > 0 ? (
                  activeLogPods.map((pod, idx) => (
                    <Bar
                      key={pod}
                      dataKey={pod}
                      name={simplifyPodName(pod)}
                      stackId="errors"
                      fill={POD_COLORS[idx % POD_COLORS.length]}
                    />
                  ))
                ) : (
                  <Bar dataKey="totalErrors" name="Log Errors" fill="#e11d48" radius={[4, 4, 0, 0]} />
                )}
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-full text-xs text-gray-400">
              No error logs recorded across pods in the selected time window.
            </div>
          )}
        </div>
      </div>

      {/* Service Latency & Response Times Chart */}
      <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-gray-100">
          <div>
            <h2 className="text-base font-bold text-gray-900">
              Service Response Latency &amp; Ping ({errorRange === "24h" ? "Past 24 Hours" : "Past 30 Days"})
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {errorRange === "24h"
                ? "Hourly ingress round-trip response latency per microservice extracted from Traefik."
                : "Daily historical service response times recorded in long-term Parquet cold storage."}
            </p>
          </div>

          <div className="inline-flex rounded-md shadow-sm">
            <button
              onClick={() => handleRangeChange("24h")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-l-md border ${
                errorRange === "24h"
                  ? "bg-[#004170] text-white border-[#004170]"
                  : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
              }`}
            >
              Past 24 Hours (Hourly)
            </button>
            <button
              onClick={() => handleRangeChange("30d")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-r-md border-t border-r border-b ${
                errorRange === "30d"
                  ? "bg-[#004170] text-white border-[#004170]"
                  : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
              }`}
            >
              Past 30 Days (Daily)
            </button>
          </div>
        </div>

        <div className="relative h-64 w-full">
          {rangeLoading && (
            <div className="absolute inset-0 bg-white/70 backdrop-blur-sm z-10 flex flex-col items-center justify-center space-y-2">
              <Spinner />
              <span className="text-xs text-gray-500 font-medium">
                Loading {errorRange === "24h" ? "hourly" : "30-day"} latency trends...
              </span>
            </div>
          )}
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
                    return (
                      <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg text-xs space-y-1.5 max-w-xs">
                        <div className="font-bold text-gray-800 border-b border-gray-100 pb-1 flex justify-between">
                          <span>{label}</span>
                          <span className="text-blue-600 font-bold">Response Times</span>
                        </div>
                        {activeEntries.length > 0 ? (
                          <div className="space-y-1 max-h-48 overflow-y-auto">
                            {activeEntries.map((p, idx) => (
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
                {errorRange === "30d"
                  ? "No historical response latency recorded in cold storage"
                  : "No active HTTP response latency recorded in the last 24 hours"}
              </p>
              <p className="text-[11px] text-gray-400 max-w-md">
                {errorRange === "30d" ? (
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
      </div>

      {/* Cluster External Network Egress (NetObserv eBPF) */}
      <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-gray-100">
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-base font-bold text-gray-900">
                Cluster External Network Egress ({errorRange === "24h" ? "Past 24 Hours" : "Past 30 Days"})
              </h2>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                NetObserv eBPF
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Outbound egress traffic to destinations outside the cluster CIDRs by source workload.
            </p>
          </div>

          <div className="inline-flex rounded-md shadow-sm">
            <button
              onClick={() => handleRangeChange("24h")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-l-md border ${
                errorRange === "24h"
                  ? "bg-[#004170] text-white border-[#004170]"
                  : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
              }`}
            >
              Past 24 Hours (Hourly)
            </button>
            <button
              onClick={() => handleRangeChange("30d")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-r-md border-t border-r border-b ${
                errorRange === "30d"
                  ? "bg-[#004170] text-white border-[#004170]"
                  : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
              }`}
            >
              Past 30 Days (Daily)
            </button>
          </div>
        </div>

        <div className="relative h-64 w-full">
          {rangeLoading && (
            <div className="absolute inset-0 bg-white/70 backdrop-blur-sm z-10 flex flex-col items-center justify-center space-y-2">
              <Spinner />
              <span className="text-xs text-gray-500 font-medium">
                Loading {errorRange === "24h" ? "hourly" : "30-day"} egress trends...
              </span>
            </div>
          )}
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
                    const totalBytes = activeEntries.reduce((sum, p) => sum + Number(p.value || 0), 0);
                    return (
                      <div className="bg-white p-3 border border-gray-200 rounded-lg shadow-lg text-xs space-y-1.5 max-w-xs">
                        <div className="font-bold text-gray-800 border-b border-gray-100 pb-1 flex justify-between">
                          <span>{label}</span>
                          <span className="text-emerald-700 font-bold">{formatBytes(totalBytes)}</span>
                        </div>
                        {activeEntries.length > 0 ? (
                          <div className="space-y-1 max-h-48 overflow-y-auto">
                            {activeEntries.map((p, idx) => (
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
                {errorRange === "30d"
                  ? "No historical external egress recorded in cold storage"
                  : "No external egress traffic detected in the last 24 hours"}
              </p>
              <p className="text-[11px] text-gray-400 max-w-md">
                {errorRange === "30d" ? (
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
      </div>

      {/* Vulnerability Evolution (Only displayed when real historical data exists) */}
      {dailyHistory.length > 0 && (
        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm space-y-4">
          <div className="border-b border-gray-100 pb-3">
            <h2 className="text-base font-bold text-gray-900">Vulnerability Evolution (Recorded History)</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Historical evolution of Critical and High security vulnerabilities over recorded daily archives.
            </p>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyHistory} margin={{ top: 10, right: 30, left: 10, bottom: 10 }}>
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
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="vulnerabilities.critical"
                  name="Critical CVEs"
                  stroke="#e11d48"
                  fillOpacity={1}
                  fill="url(#critGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="vulnerabilities.high"
                  name="High CVEs"
                  stroke="#f97316"
                  fillOpacity={1}
                  fill="url(#highGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* --- VISUAL GROUP: JUPYTERLAB USER SESSIONS --- */}
      {/* ============================================================ */}
      <div className="border border-indigo-200 bg-indigo-50/20 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-indigo-100 pb-3">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-indigo-600 rounded-lg text-white">
              <CommandLineIcon className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">JupyterLab User Sessions (JupyterHub)</h2>
              <p className="text-xs text-gray-500">
                Interactive computing environments spawned by users inside workspace namespace
              </p>
            </div>
          </div>
          <span
            className={`text-xs px-2.5 py-1 rounded font-semibold ${
              jupyterSessions.length > 0
                ? "bg-emerald-100 text-emerald-800"
                : "bg-gray-100 text-gray-600"
            }`}
          >
            {jupyterSessions.length > 0
              ? `${jupyterSessions.length} Active ${jupyterSessions.length === 1 ? "Session" : "Sessions"}`
              : "Idle / No Sessions"}
          </span>
        </div>

        {jupyterSessions.length === 0 ? (
          <div className="bg-white border border-dashed border-gray-300 rounded-lg p-5 flex items-center justify-between">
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
          <div className="space-y-4">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Active Sessions</span>
                <p className="text-2xl font-bold text-indigo-700 mt-1">{jupyterSessions.length}</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {uniqueJupyterUsers} unique {uniqueJupyterUsers === 1 ? "user" : "users"}
                </p>
              </div>
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Allocated Memory</span>
                <p className="text-sm font-bold text-gray-900 mt-1 truncate" title={allocatedMemText}>
                  {allocatedMemText}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">Requests / Limits</p>
              </div>
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Allocated CPU</span>
                <p className="text-sm font-bold text-gray-900 mt-1 truncate" title={allocatedCpuText}>
                  {allocatedCpuText}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">Requests / Limits</p>
              </div>
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">GPU Acceleration</span>
                <p className="text-lg font-bold text-purple-700 mt-1">
                  {totalGpus > 0 ? `${totalGpus} GPU${totalGpus > 1 ? "s" : ""}` : "None"}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">Dedicated accelerators</p>
              </div>
            </div>

            {/* Sessions Table */}
            <div className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-xs">
                  <thead className="bg-gray-50 font-semibold text-gray-600 uppercase">
                    <tr>
                      <th className="px-4 py-3 text-left">User / Worker Pod</th>
                      <th className="px-4 py-3 text-left">Status</th>
                      <th className="px-4 py-3 text-left">Allocated Resources</th>
                      <th className="px-4 py-3 text-left">Live Usage</th>
                      <th className="px-4 py-3 text-left">Image Version</th>
                      <th className="px-4 py-3 text-left">Session Uptime</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white">
                    {jupyterSessions.map((session, idx) => {
                      const username = session.jupyter_user || session.pod.replace(/^jupyter-(.+?)(?:-worker)?$/, "$1");
                      const memText = session.memory_request || session.memory_limit
                        ? `${session.memory_request || "0"} / ${session.memory_limit || "unlimited"}`
                        : "Default";
                      const cpuText = session.cpu_request || session.cpu_limit
                        ? `${session.cpu_request || "0"} / ${session.cpu_limit || "unlimited"}`
                        : "Default";
                      const gpuText = session.gpu_limit && session.gpu_limit !== "0" ? ` • ${session.gpu_limit} GPU` : "";

                      return (
                        <tr key={idx} className="hover:bg-gray-50 transition-colors">
                          <td className="px-4 py-3">
                            <span className="font-bold text-indigo-900 block">{username}</span>
                            <span className="text-[11px] font-mono text-gray-400 truncate max-w-xs block" title={session.pod}>
                              {session.pod}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${
                                session.status === "Running"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {session.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-gray-700">
                            <div>CPU: {cpuText}</div>
                            <div>RAM: {memText}{gpuText}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-gray-700">
                            <div>{session.cpu_usage_cores.toFixed(2)} cores</div>
                            <div>{formatBytes(session.memory_usage_bytes)}</div>
                          </td>
                          <td className="px-4 py-3 text-gray-600 font-mono text-[11px] max-w-xs truncate" title={session.image_version || "default"}>
                            {session.image_version ? session.image_version.split("/").pop() : "default"}
                          </td>
                          <td className="px-4 py-3 text-gray-600 font-medium">
                            {formatUptime(session.uptime_seconds)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 30-Day Jupyter Sessions & Resource Evolution Chart - ALWAYS VISIBLE */}
        {jupyterPoints.length > 0 && (
          <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
              <div>
                <h4 className="text-xs font-semibold text-gray-700 uppercase">
                  JupyterLab 30-Day Historical Trend (Cold Parquet Storage)
                </h4>
                <p className="text-[11px] text-gray-400">
                  Historical evolution of user notebook sessions and allocated Kubernetes compute resources.
                </p>
              </div>
              <div className="inline-flex rounded-md shadow-sm border border-gray-300 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setJupyterMetricMode("sessions")}
                  className={`px-2.5 py-1 text-xs font-medium rounded ${
                    jupyterMetricMode === "sessions"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  Sessions
                </button>
                <button
                  type="button"
                  onClick={() => setJupyterMetricMode("cpu")}
                  className={`px-2.5 py-1 text-xs font-medium rounded ${
                    jupyterMetricMode === "cpu"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  CPU Cores
                </button>
                <button
                  type="button"
                  onClick={() => setJupyterMetricMode("mem")}
                  className={`px-2.5 py-1 text-xs font-medium rounded ${
                    jupyterMetricMode === "mem"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-gray-600 hover:text-gray-900"
                  }`}
                >
                  RAM (GB)
                </button>
              </div>
            </div>

            <div className="h-44 w-full">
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
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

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
