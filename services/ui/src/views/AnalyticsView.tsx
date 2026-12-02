import React, { useEffect, useState, useCallback } from "react";
import {
  getAnalyticsTelemetry,
  clearHistoricTelemetry,
  getAnalyticsQuarterlyReport,
  AnalyticsTelemetryResponse,
  AnalyticsMetricItem,
  OperationsReportResponse
} from "../utils/api";
import Spinner from "../components/global/Spinner";
import Modal from "../components/Modal";
import toast from "react-hot-toast";
import {
  ChartBarIcon,
  GlobeAltIcon,
  CircleStackIcon,
  TagIcon,
  FireIcon,
  MagnifyingGlassIcon,
  PlusCircleIcon,
  PencilSquareIcon,
  TrashIcon,
  Square3Stack3DIcon,
  MapPinIcon,
  DocumentTextIcon,
  ArrowDownTrayIcon,
  ClipboardDocumentIcon,
  ClipboardDocumentCheckIcon,
  ExclamationTriangleIcon,
  ChevronRightIcon,
  FolderIcon,
  ChartPieIcon
} from "@heroicons/react/24/outline";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell
} from "recharts";

const APP_COLORS: Record<string, string> = {
  "eoapi-stac": "#004170",
  "eoapi-titiler": "#00a3e0",
  "eoapi-tipg": "#10b981",
  "workspace-ui": "#f97316",
  "matomo-spa": "#8b5cf6",
  default: "#64748b"
};

export const AnalyticsView: React.FC = () => {
  const [data, setData] = useState<AnalyticsTelemetryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedApp, setSelectedApp] = useState<string>("all");

  // Report Modal States
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportData, setReportData] = useState<OperationsReportResponse | null>(null);
  const [selectedQuarter, setSelectedQuarter] = useState<string>("Q4 2026");
  const [copied, setCopied] = useState(false);

  // Clear Historic Data States
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearingHistoric, setClearingHistoric] = useState(false);

  // STAC 30-Day Evolution Modal State
  const [stacMutationsModalOpen, setStacMutationsModalOpen] = useState(false);

  // Matomo Chart Mode State
  const [matomoChartMode, setMatomoChartMode] = useState<"visits" | "pageviews" | "events">("visits");

  // Collapsible state for eoAPI suite
  const [eoapiCollapsed, setEoapiCollapsed] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const res = await getAnalyticsTelemetry();
      setData(res);
    } catch (err: any) {
      toast.error(err.message || "Failed to load analytics telemetry");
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

  const handleConfirmClearHistoric = async () => {
    setClearingHistoric(true);
    try {
      const res = await clearHistoricTelemetry(true, 30, "analytics");
      if (res.success) {
        toast.success(`Analytics cold data deleted (${res.deletedCount} files). Re-sync initiated!`);
        setClearModalOpen(false);
        await fetchData();
      } else {
        toast.error(res.reason || "Failed to clear analytics cold storage");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to clear analytics cold data");
    } finally {
      setClearingHistoric(false);
    }
  };

  const fetchReport = async (quarterStr: string) => {
    setReportLoading(true);
    try {
      const res = await getAnalyticsQuarterlyReport(undefined, quarterStr);
      setReportData(res);
    } catch (err: any) {
      toast.error(err.message || "Failed to generate analytics quarterly report");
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
      toast.success("Analytics report copied to clipboard! Ready to paste into Word or Docs.");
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
    const filename = `gitargo-analytics-report-${selectedQuarter.replace(/\s+/g, "-").toLowerCase()}.md`;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${filename}`);
  };

  const summary = data?.summary || {
    totalRequests: 0,
    activeApps: 0,
    byAppType: {}
  };

  const items: AnalyticsMetricItem[] = data?.items || [];
  const filteredItems = selectedApp === "all" ? items : items.filter((i) => i.app_type === selectedApp);
  const dailyHistory = data?.trends?.dailyHistory || [];

  // Overall Top Access Target across 30-day cold storage and today's live activity
  const overallTargetMap: Record<string, number> = {};

  // 1. Add from 30d Parquet top public files
  if (data?.trends?.fileBrowser?.topFiles) {
    for (const f of data.trends.fileBrowser.topFiles) {
      const key = f.key.startsWith("/") ? f.key : `/${f.key}`;
      overallTargetMap[key] = (overallTargetMap[key] || 0) + f.count;
    }
  }

  // 2. Add from 30d Parquet top STAC collections
  if (data?.trends?.topCollections) {
    for (const c of data.trends.topCollections) {
      const key = `/collections/${c.collection}`;
      overallTargetMap[key] = (overallTargetMap[key] || 0) + c.count;
    }
  }

  // 3. Add or merge today's live items
  for (const item of items) {
    const key = item.endpoint || item.event_name || "/";
    const count = item.request_count || 0;
    overallTargetMap[key] = Math.max(overallTargetMap[key] || 0, count);
  }

  const sortedOverallTargets = Object.entries(overallTargetMap).sort((a, b) => b[1] - a[1]);
  const topOverallResource = sortedOverallTargets[0] || ["/", 0];
  const topOverallEndpoint = topOverallResource[0];
  const topOverallEndpointCount = topOverallResource[1];
  const topOverallEndpointDisplay = topOverallEndpoint.split("/").pop() || topOverallEndpoint;

  // 30-Day Total Evaluated Requests across all recorded days
  const total30dRequests = dailyHistory.reduce((acc, d) => acc + (d.totalRequests || 0), 0) || summary.totalRequests;

  // --- STAC (eoapi-stac) Analytics ---
  const stacItems = items.filter((i) => i.app_type === "eoapi-stac");
  const isStacActive = stacItems.some((i) => (i.request_count || 0) > 0);

  const stacCollectionCounts: Record<string, number> = {};
  let stacSearches = 0;
  let stacCreates = 0;
  let stacUpdates = 0;
  let stacDeletes = 0;

  for (const i of stacItems) {
    const count = i.request_count || 0;
    if (i.event_category === "collection_access") {
      const colName = i.event_name || i.endpoint.replace("/collections/", "");
      stacCollectionCounts[colName] = (stacCollectionCounts[colName] || 0) + count;
      if (i.method === "POST" || i.event_action === "POST") stacCreates += count;
      if (i.method === "PUT" || i.method === "PATCH" || i.event_action === "PUT") stacUpdates += count;
      if (i.method === "DELETE" || i.event_action === "DELETE") stacDeletes += count;
    } else if (i.event_category === "search" || i.endpoint.includes("/search")) {
      stacSearches += count;
    }
  }

  const topStacCollections = Object.entries(stacCollectionCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([collection, count]) => ({ collection, count }));

  const mostAccessedStacCollection = topStacCollections[0]?.collection || "None";
  const totalStacMutations = stacCreates + stacUpdates + stacDeletes;

  // --- TiTiler (eoapi-titiler) Analytics ---
  const titilerItems = items.filter((i) => i.app_type === "eoapi-titiler");
  const isTitilerActive = titilerItems.some((i) => (i.request_count || 0) > 0);
  const titilerLayerCounts: Record<string, number> = {};
  let titilerRenders = 0;

  for (const i of titilerItems) {
    const count = i.request_count || 0;
    const layer = i.event_name || i.endpoint.replace("/tiles/", "");
    titilerLayerCounts[layer] = (titilerLayerCounts[layer] || 0) + count;
    titilerRenders += count;
  }

  const topTitilerLayers = Object.entries(titilerLayerCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([layer, count]) => ({ layer, count }));

  // --- TiPg (eoapi-tipg) Analytics ---
  const tipgItems = items.filter((i) => i.app_type === "eoapi-tipg");
  const isTipgActive = tipgItems.some((i) => (i.request_count || 0) > 0);
  const tipgCollectionCounts: Record<string, number> = {};
  let tipgFeatureQueries = 0;

  for (const i of tipgItems) {
    const count = i.request_count || 0;
    const col = i.event_name || i.endpoint.replace("/collections/", "");
    tipgCollectionCounts[col] = (tipgCollectionCounts[col] || 0) + count;
    tipgFeatureQueries += count;
  }

  const topTipgCollections = Object.entries(tipgCollectionCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([collection, count]) => ({ collection, count }));

  // --- Workspace UI S3 File Browser Analytics ---
  const fileBrowserItems = items.filter((i) => i.app_type === "workspace-ui");
  const isFileBrowserActive =
    fileBrowserItems.some((i) => (i.request_count || 0) > 0) ||
    (data?.trends?.fileBrowser?.totalPresigned || 0) > 0;
  const totalPresignedToday = fileBrowserItems.reduce((acc, i) => acc + (i.request_count || 0), 0);

  // Combine actual download totals from 30d cold storage and today's live activity
  const allFilesMap: Record<string, number> = {};
  if (data?.trends?.fileBrowser?.topFiles) {
    for (const f of data.trends.fileBrowser.topFiles) {
      allFilesMap[f.key] = (allFilesMap[f.key] || 0) + f.count;
    }
  }
  for (const item of fileBrowserItems) {
    const key = item.event_name || item.endpoint.replace(/^\//, "");
    allFilesMap[key] = Math.max(allFilesMap[key] || 0, item.request_count || 0);
  }

  const topPresignedFiles = Object.entries(allFilesMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([key, count]) => ({ key, count }));

  const uniqueFiles = Object.keys(allFilesMap).length;
  const topPresignedFile = topPresignedFiles[0]?.key || "None";
  const totalPresignedAll =
    data?.trends?.fileBrowser?.totalPresigned && data.trends.fileBrowser.totalPresigned > totalPresignedToday
      ? data.trends.fileBrowser.totalPresigned
      : Object.values(allFilesMap).reduce((a, b) => a + b, 0) || totalPresignedToday;

  // --- Matomo SPA Analytics ---
  const matomoItems = items.filter((i) => i.app_type === "matomo-spa");
  const matomoPoints = data?.trends?.matomo?.points || [];
  const matomoTopPages = data?.trends?.matomo?.topPages || [];
  const matomoTopEvents = data?.trends?.matomo?.topEvents || [];

  const total30dVisits = data?.trends?.matomo?.totalVisits || 0;
  const total30dPageviews = data?.trends?.matomo?.totalPageviews || 0;
  const total30dUniqueVisitors = data?.trends?.matomo?.totalUniqueVisitors || 0;
  const total30dEvents = data?.trends?.matomo?.totalEvents || 0;

  // Live today extractions
  const summaryItem = matomoItems.find((i) => i.event_category === "visit_summary");
  let liveSummary: any = {};
  if (summaryItem?.details_json) {
    try {
      liveSummary = JSON.parse(summaryItem.details_json);
    } catch (e) {}
  }

  const liveVisits = Number(liveSummary.nb_visits || summaryItem?.request_count || 0);
  const liveUniqVisitors = Number(liveSummary.nb_uniq_visitors || 0);
  const livePageviews = Number(liveSummary.nb_actions || 0);
  const liveEvents = matomoItems
    .filter((i) => i.event_category === "custom_event")
    .reduce((acc, i) => acc + (i.request_count || 0), 0);

  const displayVisits = Math.max(total30dVisits, liveVisits);
  const displayPageviews = Math.max(total30dPageviews, livePageviews);
  const displayUniqueVisitors = Math.max(total30dUniqueVisitors, liveUniqVisitors);
  const displayEvents = Math.max(total30dEvents, liveEvents);

  const isMatomoActive =
    matomoItems.some((i) => (i.request_count || 0) > 0) ||
    displayVisits > 0 ||
    displayPageviews > 0 ||
    displayEvents > 0;

  // Merge live pageviews and 30d top pages
  const allPagesMap: Record<string, number> = {};
  for (const p of matomoTopPages) {
    allPagesMap[p.url] = p.hits;
  }
  for (const i of matomoItems.filter((i) => i.event_category === "pageview")) {
    const url = i.event_name || i.endpoint || "/";
    allPagesMap[url] = Math.max(allPagesMap[url] || 0, i.request_count || 0);
  }
  const topVisitedPages = Object.entries(allPagesMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([url, hits]) => ({ url, hits }));

  // Merge live events and 30d top events
  const allEventsMap: Record<string, number> = {};
  for (const e of matomoTopEvents) {
    allEventsMap[e.category] = e.count;
  }
  for (const i of matomoItems.filter((i) => i.event_category === "custom_event")) {
    const cat = i.event_name || "event";
    allEventsMap[cat] = Math.max(allEventsMap[cat] || 0, i.request_count || 0);
  }
  const topCustomEvents = Object.entries(allEventsMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([category, count]) => ({ category, count }));

  // Aggregated traffic by app type for Pie Chart
  const appShareData = Object.entries(summary.byAppType)
    .filter(([, val]) => val.total_requests > 0)
    .map(([key, val]) => ({
      name: key,
      value: val.total_requests
    }));

  // STAC 30-Day Evolution Points
  const stacMutationPoints = data?.trends?.stacMutations?.points || [];
  const fileBrowserPoints = data?.trends?.fileBrowser?.points || [];

  const isEoapiSuiteActive = isStacActive || isTitilerActive || isTipgActive;

  // Auto-collapse eoapi block if no services are running in this namespace
  useEffect(() => {
    if (!isEoapiSuiteActive) {
      setEoapiCollapsed(true);
    } else {
      setEoapiCollapsed(false);
    }
  }, [isEoapiSuiteActive]);

  // Collapsible state for Matomo
  const [matomoCollapsed, setMatomoCollapsed] = useState(false);

  useEffect(() => {
    if (!isMatomoActive) {
      setMatomoCollapsed(true);
    } else {
      setMatomoCollapsed(false);
    }
  }, [isMatomoActive]);

  if (loading) {
    return (
      <div className="flex justify-center items-center h-full min-h-[400px]">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 overflow-y-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-200 pb-5">
        <div>
          <div className="flex items-center space-x-3">
            <h1 className="text-2xl font-bold text-[#004170]">Workspace Analytics Dashboard</h1>
            <span className="flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-100 text-[#004170] border border-blue-200">
              <span className="w-2 h-2 mr-1.5 bg-[#004170] rounded-full animate-pulse" />
              Service Access Tracking
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Granular usage tracking across eoAPI geospatial services, S3 file browser, and application workflows
          </p>
        </div>

        <div className="flex items-center space-x-3 flex-wrap gap-2">
          <button
            onClick={handleOpenReport}
            className="inline-flex items-center px-3.5 py-2 border border-gray-300 shadow-sm text-xs font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none transition-colors"
            title="Export quarterly analytics & service access report"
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
                ? "Delete historical analytics Parquet partitions on S3 and re-extract"
                : "Cold storage is not configured"
            }
          >
            <TrashIcon className="h-4 w-4 mr-1.5 text-rose-600" />
            Clear Historic Data
          </button>
        </div>
      </div>

      {/* TOP HERO CARDS: Workspace-Wide Overview */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">30-Day Workspace Traffic</p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">{total30dRequests.toLocaleString()}</h3>
              <p className="text-xs text-gray-500 mt-1">{summary.totalRequests.toLocaleString()} requests recorded today</p>
            </div>
            <div className="p-3 bg-blue-50 text-[#004170] rounded-lg">
              <FireIcon className="h-6 w-6" />
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Active Services</p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">{summary.activeApps} Services</h3>
              <p className="text-xs text-gray-500 mt-1">Generating access events</p>
            </div>
            <div className="p-3 bg-emerald-50 text-emerald-600 rounded-lg">
              <ChartBarIcon className="h-6 w-6" />
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Top Target (30 Days)</p>
              <h3 className="text-base font-bold text-gray-900 mt-1 truncate max-w-[180px]" title={topOverallEndpoint}>
                {topOverallEndpointDisplay}
              </h3>
              <p className="text-xs text-gray-500 mt-1">{topOverallEndpointCount.toLocaleString()} total accesses</p>
            </div>
            <div className="p-3 bg-purple-50 text-purple-600 rounded-lg">
              <GlobeAltIcon className="h-6 w-6" />
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Cold Storage Archive</p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">
                {dailyHistory.length > 0 ? `${dailyHistory.length} Days` : data?.coldStorage?.enabled ? "Active" : "Disabled"}
              </h3>
              <p className="text-xs text-gray-500 mt-1">Parquet partitions in S3</p>
            </div>
            <div className="p-3 bg-slate-50 text-slate-600 rounded-lg">
              <CircleStackIcon className="h-6 w-6" />
            </div>
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* --- VISUAL GROUP: S3 FILE BROWSER & PUBLIC SHARING --- */}
      {/* ============================================================ */}
      <div className="border border-orange-200 bg-orange-50/20 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-orange-100 pb-3">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-orange-500 rounded-lg text-white">
              <FolderIcon className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">S3 File Browser &amp; Public Downloads (workspace-ui)</h2>
              <p className="text-xs text-gray-500">
                Tracking public file downloads and presigned URL accesses for bucket files
              </p>
            </div>
          </div>
          <span
            className={`text-xs px-2.5 py-1 rounded font-semibold ${
              isFileBrowserActive
                ? "bg-emerald-100 text-emerald-800"
                : "bg-gray-100 text-gray-600"
            }`}
          >
            {isFileBrowserActive ? "Active Sharing" : "Idle / No Shares"}
          </span>
        </div>

        {!isFileBrowserActive ? (
          <div className="bg-white border border-dashed border-gray-300 rounded-lg p-5 flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="p-2 bg-gray-100 rounded-lg text-gray-400">
                <FolderIcon className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-xs font-semibold text-gray-700">No Public File Downloads Detected</h4>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  No presigned file access events logged by the workspace-ui container in this namespace.
                </p>
              </div>
            </div>
            <span className="text-xs px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-medium">
              Idle
            </span>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Total Presigned Downloads</span>
                <p className="text-2xl font-bold text-orange-600 mt-1">{totalPresignedAll.toLocaleString()}</p>
                <p className="text-xs text-gray-400 mt-0.5">Recorded download accesses</p>
              </div>
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Unique Files Shared</span>
                <p className="text-2xl font-bold text-gray-900 mt-1">{uniqueFiles.toLocaleString()}</p>
                <p className="text-xs text-gray-400 mt-0.5">Distinct public S3 files</p>
              </div>
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Top Accessed File</span>
                <p className="text-base font-bold text-gray-900 mt-1 truncate" title={topPresignedFile}>
                  {topPresignedFile.split("/").pop()}
                </p>
                <p className="text-xs text-gray-400 mt-0.5 font-mono truncate">{topPresignedFile}</p>
              </div>
            </div>

            {/* 30-Day Presigned Downloads Evolution Chart */}
            {fileBrowserPoints.length > 0 && (
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm space-y-2">
                <div className="flex justify-between items-center mb-1">
                  <h4 className="text-xs font-semibold text-gray-700 uppercase">
                    Daily Presigned Downloads (Last 30 Days)
                  </h4>
                  <span className="text-xs font-mono text-gray-500 font-medium">
                    {totalPresignedAll.toLocaleString()} total downloads
                  </span>
                </div>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={fileBrowserPoints} margin={{ top: 5, right: 30, left: 10, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={35} />
                      <Tooltip />
                      <Bar dataKey="downloads" name="Presigned Downloads" fill="#f97316" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {topPresignedFiles.length > 0 && (
              <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm">
                <h4 className="text-xs font-semibold text-gray-700 uppercase mb-3">Most Accessed Public Files</h4>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200 text-xs">
                    <thead className="bg-gray-50 text-gray-600 font-semibold uppercase">
                      <tr>
                        <th className="px-3 py-2 text-left">S3 Key / File Path</th>
                        <th className="px-3 py-2 text-left">Presigned Downloads</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white">
                      {topPresignedFiles.map((f, idx) => (
                        <tr key={idx} className="hover:bg-gray-50">
                          <td className="px-3 py-2 font-mono text-gray-800 font-medium">{f.key}</td>
                          <td className="px-3 py-2 text-orange-600 font-bold">{f.count.toLocaleString()} downloads</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ============================================================ */}
      {/* --- VISUAL GROUP: eoAPI GEOSPATIAL SERVICES SUITE --- */}
      {/* ============================================================ */}
      {!isEoapiSuiteActive && eoapiCollapsed ? (
        <div className="border border-gray-200 bg-gray-50/70 rounded-xl p-4 transition-all">
          <button
            type="button"
            onClick={() => setEoapiCollapsed(false)}
            className="w-full flex items-center justify-between focus:outline-none"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2 bg-gray-200 rounded-lg text-gray-400">
                <GlobeAltIcon className="h-5 w-5" />
              </div>
              <div className="text-left">
                <div className="flex items-center space-x-2">
                  <h3 className="text-sm font-bold text-gray-700">eoAPI Geospatial Services Suite</h3>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-gray-200 text-gray-600">
                    Inactive in this workspace
                  </span>
                </div>
                <p className="text-xs text-gray-400 mt-0.5">
                  STAC, TiTiler, and TiPg are not running in this namespace. Click to expand.
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-1 text-xs text-gray-500 font-medium">
              <span>Expand</span>
              <ChevronRightIcon className="h-4 w-4 text-gray-400" />
            </div>
          </button>
        </div>
      ) : (
        <div className="border-2 border-blue-200 bg-blue-50/20 rounded-xl p-5 space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-blue-100 pb-3">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 bg-[#004170] rounded-lg text-white">
                <GlobeAltIcon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#004170]">eoAPI Geospatial Services Suite</h2>
                <p className="text-xs text-gray-500">
                  Interconnected cloud-native services: STAC Catalog, TiTiler Dynamic Raster Tiles, and TiPg Vector Features
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <span
                className={`text-xs px-2.5 py-1 rounded font-semibold ${
                  isEoapiSuiteActive
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-gray-100 text-gray-600"
                }`}
              >
                {isEoapiSuiteActive ? "Active Ingress" : "Suite Inactive in Workspace"}
              </span>
              {!isEoapiSuiteActive && (
                <button
                  type="button"
                  onClick={() => setEoapiCollapsed(true)}
                  className="text-xs text-gray-500 hover:text-gray-800 underline ml-2"
                >
                  Collapse
                </button>
              )}
            </div>
          </div>

          {/* 1. STAC API (eoapi-stac) Block */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#004170]" />
                <h3 className="text-sm font-bold text-gray-900">STAC Metadata Catalog (eoapi-stac)</h3>
              </div>
              {isStacActive && (
                <span className="text-xs font-mono text-gray-500">
                  {stacItems.reduce((acc, i) => acc + (i.request_count || 0), 0).toLocaleString()} total requests
                </span>
              )}
            </div>

            {!isStacActive ? (
              <div className="bg-white border border-dashed border-gray-300 rounded-lg p-5 flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="p-2 bg-gray-100 rounded-lg text-gray-400">
                    <CircleStackIcon className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-gray-700">Service Not Running or Idle</h4>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      No active STAC catalog requests or deployed pods detected in this workspace namespace.
                    </p>
                  </div>
                </div>
                <span className="text-xs px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-medium">
                  Not Running
                </span>
              </div>
            ) : (
              <div className="space-y-4">
                {/* STAC HERO CARDS: Nested inside eoAPI Suite */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Top Collection</p>
                        <h4 className="text-lg font-bold text-gray-900 mt-1 truncate max-w-[170px]" title={mostAccessedStacCollection}>
                          {mostAccessedStacCollection}
                        </h4>
                        <p className="text-xs text-gray-500 mt-1">Most queried catalog</p>
                      </div>
                      <div className="p-2.5 bg-cyan-50 text-cyan-600 rounded-lg">
                        <GlobeAltIcon className="h-5 w-5" />
                      </div>
                    </div>
                  </div>

                  <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Catalog Searches</p>
                        <h4 className="text-xl font-bold text-gray-900 mt-1">{stacSearches.toLocaleString()}</h4>
                        <p className="text-xs text-gray-500 mt-1">POST &amp; GET /search queries</p>
                      </div>
                      <div className="p-2.5 bg-blue-50 text-[#004170] rounded-lg">
                        <MagnifyingGlassIcon className="h-5 w-5" />
                      </div>
                    </div>
                  </div>

                  {/* Clickable Collection Mutations Card */}
                  <div
                    onClick={() => setStacMutationsModalOpen(true)}
                    className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm hover:shadow-md hover:border-purple-300 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Collection Mutations</p>
                        <h4 className="text-xl font-bold text-purple-700 mt-1">{totalStacMutations.toLocaleString()}</h4>
                        <p className="text-xs text-gray-500 mt-1">Creates / Updates / Deletions</p>
                      </div>
                      <div className="p-2.5 bg-purple-50 text-purple-600 rounded-lg group-hover:bg-purple-100 transition-colors">
                        <PlusCircleIcon className="h-5 w-5" />
                      </div>
                    </div>
                    <div className="mt-3 pt-2 border-t border-gray-100 flex items-center justify-between text-xs text-purple-600 font-semibold group-hover:underline">
                      <span>30-Day Trend &amp; Evolution</span>
                      <ChevronRightIcon className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>

                {/* STAC Operations & Collections Breakdown */}
                <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 bg-gray-50 rounded-md border border-gray-100">
                      <span className="text-xs text-gray-500 block">Searches (/search)</span>
                      <p className="text-lg font-bold text-gray-900 mt-0.5">{stacSearches.toLocaleString()}</p>
                    </div>
                    <div className="p-3 bg-gray-50 rounded-md border border-gray-100">
                      <span className="text-xs text-gray-500 block">New Collections (POST)</span>
                      <p className="text-lg font-bold text-emerald-700 mt-0.5">{stacCreates.toLocaleString()}</p>
                    </div>
                    <div className="p-3 bg-gray-50 rounded-md border border-gray-100">
                      <span className="text-xs text-gray-500 block">Updates (PUT/PATCH)</span>
                      <p className="text-lg font-bold text-amber-700 mt-0.5">{stacUpdates.toLocaleString()}</p>
                    </div>
                    <div className="p-3 bg-gray-50 rounded-md border border-gray-100">
                      <span className="text-xs text-gray-500 block">Deletions (DELETE)</span>
                      <p className="text-lg font-bold text-rose-700 mt-0.5">{stacDeletes.toLocaleString()}</p>
                    </div>
                  </div>

                  {topStacCollections.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold text-gray-700 uppercase mb-2">Most Accessed Collections</h4>
                      <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={topStacCollections} margin={{ top: 5, right: 30, left: 10, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="collection" tick={{ fontSize: 11 }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={35} />
                            <Tooltip />
                            <Bar dataKey="count" name="Access Count" fill="#004170" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 2. TiTiler (eoapi-titiler) Block */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#00a3e0]" />
                <h3 className="text-sm font-bold text-gray-900">Dynamic Raster Tile Engine (eoapi-titiler)</h3>
              </div>
              {isTitilerActive && (
                <span className="text-xs font-mono text-gray-500">{titilerRenders.toLocaleString()} tile renders</span>
              )}
            </div>

            {!isTitilerActive ? (
              <div className="bg-white border border-dashed border-gray-300 rounded-lg p-5 flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="p-2 bg-gray-100 rounded-lg text-gray-400">
                    <Square3Stack3DIcon className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-gray-700">Service Not Running or Idle</h4>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      No active TiTiler dynamic raster rendering detected in this workspace namespace.
                    </p>
                  </div>
                </div>
                <span className="text-xs px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-medium">
                  Not Running
                </span>
              </div>
            ) : (
              <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 bg-gray-50 rounded-md border border-gray-100">
                    <span className="text-xs text-gray-500">Total Tile Renders</span>
                    <p className="text-xl font-bold text-gray-900 mt-1">{titilerRenders.toLocaleString()}</p>
                  </div>
                  <div className="p-3 bg-gray-50 rounded-md border border-gray-100">
                    <span className="text-xs text-gray-500">Top Rendered Layer</span>
                    <p className="text-base font-bold text-cyan-800 mt-1 truncate">
                      {topTitilerLayers[0]?.layer || "None"}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. TiPg (eoapi-tipg) Block */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]" />
                <h3 className="text-sm font-bold text-gray-900">OGC Vector Features Engine (eoapi-tipg)</h3>
              </div>
              {isTipgActive && (
                <span className="text-xs font-mono text-gray-500">{tipgFeatureQueries.toLocaleString()} feature queries</span>
              )}
            </div>

            {!isTipgActive ? (
              <div className="bg-white border border-dashed border-gray-300 rounded-lg p-5 flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="p-2 bg-gray-100 rounded-lg text-gray-400">
                    <MapPinIcon className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-gray-700">Service Not Running or Idle</h4>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      No active TiPg vector feature access detected in this workspace namespace.
                    </p>
                  </div>
                </div>
                <span className="text-xs px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-medium">
                  Not Running
                </span>
              </div>
            ) : (
              <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 bg-gray-50 rounded-md border border-gray-100">
                    <span className="text-xs text-gray-500">Feature Query Volume</span>
                    <p className="text-xl font-bold text-gray-900 mt-1">{tipgFeatureQueries.toLocaleString()}</p>
                  </div>
                  <div className="p-3 bg-gray-50 rounded-md border border-gray-100">
                    <span className="text-xs text-gray-500">Top Vector Collection</span>
                    <p className="text-base font-bold text-emerald-800 mt-1 truncate">
                      {topTipgCollections[0]?.collection || "None"}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* --- VISUAL GROUP: MATOMO SPA USER ANALYTICS --- */}
      {/* ============================================================ */}
      {!isMatomoActive && matomoCollapsed ? (
        <div className="border border-gray-200 bg-gray-50/70 rounded-xl p-4 transition-all">
          <button
            type="button"
            onClick={() => setMatomoCollapsed(false)}
            className="w-full flex items-center justify-between focus:outline-none"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2 bg-gray-200 rounded-lg text-gray-400">
                <ChartPieIcon className="h-5 w-5" />
              </div>
              <div className="text-left">
                <div className="flex items-center space-x-2">
                  <h3 className="text-sm font-bold text-gray-700">Web Analytics &amp; User Events (Matomo SPA)</h3>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-gray-200 text-gray-600">
                    Inactive in this workspace
                  </span>
                </div>
                <p className="text-xs text-gray-400 mt-0.5">
                  Matomo analytics is not configured or idle in this namespace. Click to expand.
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-1 text-xs text-gray-500 font-medium">
              <span>Expand</span>
              <ChevronRightIcon className="h-4 w-4 text-gray-400" />
            </div>
          </button>
        </div>
      ) : (
        <div className="border border-purple-200 bg-purple-50/20 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-purple-100 pb-3">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 bg-purple-600 rounded-lg text-white">
                <ChartPieIcon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-gray-900">Web Analytics &amp; User Events (Matomo SPA)</h2>
                <p className="text-xs text-gray-500">
                  Client-side SPA user interactions, pageviews, and custom workflow triggers
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <span
                className={`text-xs px-2.5 py-1 rounded font-semibold ${
                  isMatomoActive
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-gray-100 text-gray-600"
                }`}
              >
                {isMatomoActive ? "Active Tracking" : "Inactive in Workspace"}
              </span>
              {!isMatomoActive && (
                <button
                  type="button"
                  onClick={() => setMatomoCollapsed(true)}
                  className="text-xs text-gray-500 hover:text-gray-800 underline ml-2"
                >
                  Collapse
                </button>
              )}
            </div>
          </div>

          {!isMatomoActive ? (
            <div className="bg-white border border-dashed border-gray-300 rounded-lg p-5 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="p-2 bg-gray-100 rounded-lg text-gray-400">
                  <ChartPieIcon className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-gray-700">Matomo Analytics Not Configured</h4>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    No MATOMO_URL or MATOMO_TOKEN_AUTH configured for this workspace. Client-side tracking is idle.
                  </p>
                </div>
              </div>
              <span className="text-xs px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-medium">
                Not Configured
              </span>
            </div>
          ) : (
          <div className="space-y-4">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Visits (Sessions)</span>
                <p className="text-2xl font-bold text-purple-700 mt-1">{displayVisits.toLocaleString()}</p>
                <p className="text-xs text-gray-400 mt-0.5">Recorded user visits</p>
              </div>
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Total Pageviews</span>
                <p className="text-2xl font-bold text-blue-700 mt-1">{displayPageviews.toLocaleString()}</p>
                <p className="text-xs text-gray-400 mt-0.5">SPA page URL hits</p>
              </div>
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Unique Visitors</span>
                <p className="text-2xl font-bold text-emerald-700 mt-1">{displayUniqueVisitors.toLocaleString()}</p>
                <p className="text-xs text-gray-400 mt-0.5">Distinct client devices</p>
              </div>
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider block">Triggered Events</span>
                <p className="text-2xl font-bold text-gray-900 mt-1">{displayEvents.toLocaleString()}</p>
                <p className="text-xs text-gray-400 mt-0.5">Custom action triggers</p>
              </div>
            </div>

            {/* 30-Day Matomo Historical Trend Chart */}
            {matomoPoints.length > 0 && (
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm space-y-3">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-gray-700 uppercase">
                      Web Analytics 30-Day Activity Evolution (Cold Parquet Storage)
                    </h4>
                    <p className="text-[11px] text-gray-400">
                      Daily user visits, pageviews, and custom triggers recorded in long-term cold archives.
                    </p>
                  </div>
                  <div className="inline-flex rounded-md shadow-sm border border-gray-300 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setMatomoChartMode("visits")}
                      className={`px-2.5 py-1 text-xs font-medium rounded ${
                        matomoChartMode === "visits"
                          ? "bg-purple-600 text-white shadow-sm"
                          : "text-gray-600 hover:text-gray-900"
                      }`}
                    >
                      Visits &amp; Visitors
                    </button>
                    <button
                      type="button"
                      onClick={() => setMatomoChartMode("pageviews")}
                      className={`px-2.5 py-1 text-xs font-medium rounded ${
                        matomoChartMode === "pageviews"
                          ? "bg-purple-600 text-white shadow-sm"
                          : "text-gray-600 hover:text-gray-900"
                      }`}
                    >
                      Pageviews
                    </button>
                    <button
                      type="button"
                      onClick={() => setMatomoChartMode("events")}
                      className={`px-2.5 py-1 text-xs font-medium rounded ${
                        matomoChartMode === "events"
                          ? "bg-purple-600 text-white shadow-sm"
                          : "text-gray-600 hover:text-gray-900"
                      }`}
                    >
                      Custom Events
                    </button>
                  </div>
                </div>

                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={matomoPoints} margin={{ top: 5, right: 30, left: 10, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={35} />
                      <Tooltip />
                      {matomoChartMode === "visits" && (
                        <>
                          <Bar dataKey="visits" name="Visits" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="uniqueVisitors" name="Unique Visitors" fill="#10b981" radius={[4, 4, 0, 0]} />
                        </>
                      )}
                      {matomoChartMode === "pageviews" && (
                        <Bar dataKey="pageviews" name="Pageviews" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                      )}
                      {matomoChartMode === "events" && (
                        <Bar dataKey="events" name="Custom Events" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      )}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Dual Ranking Tables: Top 10 Visited Pages & Top Custom Events */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Top 10 Visited Pages */}
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm space-y-3">
                <h4 className="text-xs font-semibold text-gray-700 uppercase">Top Visited Pages / Paths</h4>
                {topVisitedPages.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-gray-200 text-xs">
                      <thead className="bg-gray-50 text-gray-600 font-semibold uppercase">
                        <tr>
                          <th className="px-3 py-2 text-left">URL Path</th>
                          <th className="px-3 py-2 text-right">Pageviews</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white">
                        {topVisitedPages.map((p, idx) => (
                          <tr key={idx} className="hover:bg-gray-50">
                            <td className="px-3 py-2 font-mono text-gray-800 font-medium truncate max-w-xs">{p.url}</td>
                            <td className="px-3 py-2 text-right text-blue-600 font-bold">{p.hits.toLocaleString()} hits</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-gray-400">No pageview URLs recorded yet.</p>
                )}
              </div>

              {/* Top Custom Events */}
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm space-y-3">
                <h4 className="text-xs font-semibold text-gray-700 uppercase">Top Custom Client Events</h4>
                {topCustomEvents.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-gray-200 text-xs">
                      <thead className="bg-gray-50 text-gray-600 font-semibold uppercase">
                        <tr>
                          <th className="px-3 py-2 text-left">Category / Label</th>
                          <th className="px-3 py-2 text-right">Triggers</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white">
                        {topCustomEvents.map((e, idx) => (
                          <tr key={idx} className="hover:bg-gray-50">
                            <td className="px-3 py-2 text-gray-800 font-medium truncate max-w-xs">{e.category}</td>
                            <td className="px-3 py-2 text-right text-purple-700 font-bold">{e.count.toLocaleString()} triggers</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-gray-400">No custom events recorded yet.</p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Traffic Distribution Across Active Applications */}
      {appShareData.length > 0 && (
        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm">
          <h2 className="text-base font-bold text-gray-900 mb-3">Traffic Distribution Across Active Applications</h2>
          <div className="h-56 w-full flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={appShareData}
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={75}
                  paddingAngle={4}
                  dataKey="value"
                >
                  {appShareData.map((entry, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={APP_COLORS[entry.name] || APP_COLORS.default}
                    />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap justify-center gap-3 mt-2">
            {appShareData.map((d) => (
              <span key={d.name} className="flex items-center text-xs text-gray-600">
                <span
                  className="w-2.5 h-2.5 rounded-full mr-1.5"
                  style={{ backgroundColor: APP_COLORS[d.name] || APP_COLORS.default }}
                />
                {d.name} ({d.value.toLocaleString()})
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Detailed Telemetry Items Table */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-200 flex justify-between items-center">
          <div>
            <h2 className="text-base font-bold text-gray-900">Application Access Events &amp; Targets</h2>
            <p className="text-xs text-gray-500 mt-0.5">Usage records saved into cold Parquet storage</p>
          </div>
          <select
            value={selectedApp}
            onChange={(e) => setSelectedApp(e.target.value)}
            className="text-xs border border-gray-300 rounded-md px-2.5 py-1.5 bg-white text-gray-800 shadow-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="all">All Applications</option>
            <option value="eoapi-stac">eoAPI STAC</option>
            <option value="eoapi-titiler">TiTiler</option>
            <option value="eoapi-tipg">TiPg</option>
            <option value="workspace-ui">S3 File Browser</option>
            <option value="matomo-spa">Matomo SPA</option>
          </select>
        </div>
        <div className="overflow-x-auto">
          {filteredItems.length > 0 ? (
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50 text-gray-600 font-semibold text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 text-left">Application</th>
                  <th className="px-4 py-3 text-left">Target / Resource</th>
                  <th className="px-4 py-3 text-left">Action / Method</th>
                  <th className="px-4 py-3 text-left">Requests</th>
                  <th className="px-4 py-3 text-left">Event Category</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {filteredItems.map((item, idx) => (
                  <tr key={`${item.app_type}-${item.endpoint}-${idx}`} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3">
                      <span
                        className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold text-white"
                        style={{ backgroundColor: APP_COLORS[item.app_type] || APP_COLORS.default }}
                      >
                        {item.app_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-800">
                      {item.event_name && item.event_name !== item.app_type ? item.event_name : item.endpoint}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-700 font-medium">
                      {item.method} ({item.event_action})
                    </td>
                    <td className="px-4 py-3 text-xs font-bold text-gray-900">
                      {(item.request_count || 0).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 flex items-center pt-4">
                      <TagIcon className="h-3.5 w-3.5 mr-1 text-gray-400" />
                      {item.event_category}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-8 text-center text-xs text-gray-400">
              No access records recorded for {selectedApp === "all" ? "this workspace" : selectedApp}.
            </div>
          )}
        </div>
      </div>

      {/* Long-Term Cold Parquet Storage Info */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center space-x-3">
          <CircleStackIcon className="h-8 w-8 text-[#004170] flex-shrink-0" />
          <div>
            <div className="flex items-center space-x-2">
              <h4 className="text-sm font-bold text-gray-900">Cold Parquet Storage</h4>
              {data?.coldStorage?.enabled ? (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-green-100 text-green-800">
                  Active (Bucket: {data.coldStorage.bucket})
                </span>
              ) : (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                  Unconfigured (Hot Telemetry Only)
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {data?.coldStorage?.enabled
                ? "Extracted telemetry is archived into cold Parquet files organized by Hive partition. Grafana Parquet datasource can query this directly."
                : "No S3 bucket configured in environment variables. Hot telemetry is fully available; cold storage Parquet saving is disabled."}
            </p>
          </div>
        </div>
        <span className="text-xs font-mono bg-white border border-gray-300 px-3 py-1.5 rounded text-gray-600 shadow-sm">
          {data?.coldStorage?.enabled
            ? `s3://${data.coldStorage.bucket}/telemetry/analytics/`
            : "S3_BUCKET / BUCKET_NAME not set"}
        </span>
      </div>

      {/* --- CONFIRMATION MODAL: DELETE HISTORIC ANALYTICS ON S3 --- */}
      {clearModalOpen && (
        <Modal title="Confirm Historic Analytics Deletion" onHide={() => !clearingHistoric && setClearModalOpen(false)}>
          <div className="p-5 space-y-4">
            <div className="flex items-start space-x-3">
              <div className="p-2.5 bg-rose-100 rounded-full flex-shrink-0 text-rose-600">
                <ExclamationTriangleIcon className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-semibold text-gray-900">
                  Are you sure you want to delete historical analytics on S3?
                </h4>
                <p className="text-sm text-gray-500">
                  This action will permanently remove all archived Parquet partition files under{" "}
                  <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded font-mono text-gray-800">
                    s3://{data?.coldStorage?.bucket || "bucket"}/telemetry/analytics/
                  </code>
                  .
                </p>
                <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-800">
                  <span className="font-semibold">Recreation Notice:</span> After deletion, the archiver will automatically re-extract fresh daily analytics partitions for the last 30 days from your workspace.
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

      {/* --- MODAL: STAC 30-DAY EVOLUTION OF MUTATIONS & SEARCHES --- */}
      {stacMutationsModalOpen && (
        <Modal title="STAC Catalog Mutations &amp; Searches (30-Day Evolution)" onHide={() => setStacMutationsModalOpen(false)}>
          <div className="p-5 max-h-[80vh] overflow-y-auto space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-md">
                <span className="text-xs text-blue-700 font-semibold block">Total Searches</span>
                <p className="text-xl font-bold text-[#004170] mt-1">
                  {stacMutationPoints.reduce((acc, p) => acc + (p.searches || 0), 0).toLocaleString()}
                </p>
              </div>
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md">
                <span className="text-xs text-emerald-700 font-semibold block">New Collections (POST)</span>
                <p className="text-xl font-bold text-emerald-800 mt-1">
                  {stacMutationPoints.reduce((acc, p) => acc + (p.creates || 0), 0).toLocaleString()}
                </p>
              </div>
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-md">
                <span className="text-xs text-amber-700 font-semibold block">Updates (PUT/PATCH)</span>
                <p className="text-xl font-bold text-amber-800 mt-1">
                  {stacMutationPoints.reduce((acc, p) => acc + (p.updates || 0), 0).toLocaleString()}
                </p>
              </div>
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-md">
                <span className="text-xs text-rose-700 font-semibold block">Deletions (DELETE)</span>
                <p className="text-xl font-bold text-rose-800 mt-1">
                  {stacMutationPoints.reduce((acc, p) => acc + (p.deletes || 0), 0).toLocaleString()}
                </p>
              </div>
            </div>

            {/* 30-Day Mutations Chart */}
            <div className="bg-gray-50 p-4 border border-gray-200 rounded-lg">
              <h4 className="text-xs font-semibold text-gray-700 uppercase mb-3">Daily Operations Timeline (Cold Storage)</h4>
              {stacMutationPoints.length > 0 ? (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stacMutationPoints} margin={{ top: 10, right: 30, left: 10, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={35} />
                      <Tooltip />
                      <Bar dataKey="searches" name="Searches" fill="#004170" stackId="stac" />
                      <Bar dataKey="creates" name="Creates (POST)" fill="#10b981" stackId="stac" />
                      <Bar dataKey="updates" name="Updates (PUT)" fill="#f59e0b" stackId="stac" />
                      <Bar dataKey="deletes" name="Deletes (DELETE)" fill="#e11d48" stackId="stac" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="text-center py-10 text-xs text-gray-400">
                  No 30-day Parquet records found. Data will populate automatically during daily archiving.
                </div>
              )}
            </div>

            {/* Detailed History Table */}
            {stacMutationPoints.length > 0 && (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-xs">
                  <thead className="bg-gray-100 font-semibold text-gray-600 uppercase">
                    <tr>
                      <th className="px-3 py-2 text-left">Date (DD.MM)</th>
                      <th className="px-3 py-2 text-left">Searches</th>
                      <th className="px-3 py-2 text-left">New Collections</th>
                      <th className="px-3 py-2 text-left">Updates</th>
                      <th className="px-3 py-2 text-left">Deletions</th>
                      <th className="px-3 py-2 text-left">Total Operations</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white">
                    {stacMutationPoints.map((p, idx) => (
                      <tr key={idx} className="hover:bg-gray-50">
                        <td className="px-3 py-2 font-mono font-medium text-gray-800">{p.time}</td>
                        <td className="px-3 py-2 text-blue-700 font-bold">{p.searches.toLocaleString()}</td>
                        <td className="px-3 py-2 text-emerald-700 font-bold">{p.creates.toLocaleString()}</td>
                        <td className="px-3 py-2 text-amber-700 font-bold">{p.updates.toLocaleString()}</td>
                        <td className="px-3 py-2 text-rose-700 font-bold">{p.deletes.toLocaleString()}</td>
                        <td className="px-3 py-2 font-mono text-gray-900 font-bold">{p.totalMutations.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* --- MODAL: QUARTERLY ANALYTICS REPORT --- */}
      {reportModalOpen && (
        <Modal title="Quarterly Analytics &amp; Service Usage Report" onHide={() => setReportModalOpen(false)}>
          <div className="p-5 max-h-[80vh] flex flex-col space-y-4">
            {/* Top Toolbar */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-gray-200">
              <div className="flex items-center space-x-2 flex-wrap gap-2">
                <label htmlFor="quarter-analytics-select" className="text-xs font-semibold text-gray-600 uppercase">
                  Report Period:
                </label>
                <select
                  id="quarter-analytics-select"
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
                      <DocumentTextIcon className="h-4 w-4 mr-1 text-white" />
                      Generate Report
                    </>
                  )}
                </button>

                {reportData?.metadata && (
                  <span className="text-xs px-2 py-0.5 rounded font-semibold bg-blue-100 text-[#004170]">
                    {reportData.metadata.totalRequests?.toLocaleString()} requests evaluated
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
                  <p className="text-xs text-gray-500">Compiling analytics telemetry and generating report from cold storage...</p>
                </div>
              ) : reportData?.markdown ? (
                <pre className="text-xs font-mono text-gray-800 whitespace-pre-wrap leading-relaxed">
                  {reportData.markdown}
                </pre>
              ) : (
                <div className="text-center py-16 space-y-3">
                  <DocumentTextIcon className="h-10 w-10 text-gray-400 mx-auto" />
                  <h4 className="text-sm font-semibold text-gray-700">On-Demand Quarterly Analytics Report</h4>
                  <p className="text-xs text-gray-500 max-w-sm mx-auto">
                    Select a report period above and click <span className="font-semibold text-gray-700">&quot;Generate Report&quot;</span> to extract cold Parquet metrics and generate the usage document.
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
          </div>
        </Modal>
      )}
    </div>
  );
};

export default AnalyticsView;
