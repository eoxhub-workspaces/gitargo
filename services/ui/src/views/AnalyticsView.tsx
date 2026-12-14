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
import MetricChartCard from "../components/MetricChartCard";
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
  ChevronDownIcon,
  ChevronUpIcon,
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
  Legend,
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

const STAC_METHOD_COLORS: Record<string, string> = {
  GET: "#10b981",
  POST: "#6366f1",
  PUT: "#f59e0b",
  PATCH: "#f97316",
  DELETE: "#ef4444"
};

const ENDPOINT_COLORS: Record<string, string> = {
  search: "#8b5cf6",
  collectionItems: "#0284c7",
  singleItem: "#06b6d4",
  collectionMetadata: "#004170",
  collectionsList: "#10b981",
  other: "#94a3b8"
};

const STATUS_COLORS: Record<string, string> = {
  status2xx: "#10b981",
  status3xx: "#3b82f6",
  status4xx: "#f97316",
  status5xx: "#ef4444"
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

  // Collapsible state for eoAPI suite and individual services
  const [eoapiCollapsed, setEoapiCollapsed] = useState(false);
  const [stacCollapsed, setStacCollapsed] = useState(false);
  const [titilerCollapsed, setTitilerCollapsed] = useState(false);
  const [tipgCollapsed, setTipgCollapsed] = useState(false);
  const [fileBrowserCollapsed, setFileBrowserCollapsed] = useState(false);
  const [matomoCollapsed, setMatomoCollapsed] = useState(false);

  // Time Range States (24h vs 30d) - strictly decoupled per service card
  const [stacTimeRange, setStacTimeRange] = useState<"24h" | "30d">("24h");
  const [titilerTimeRange, setTitilerTimeRange] = useState<"24h" | "30d">("24h");
  const [tipgTimeRange, setTipgTimeRange] = useState<"24h" | "30d">("24h");
  const [fileBrowserTimeRange, setFileBrowserTimeRange] = useState<"24h" | "30d">("30d");
  const [matomoTimeRange, setMatomoTimeRange] = useState<"24h" | "30d">("30d");

  // In-place Selected Metric States (switches chart data without modals)
  const [stacActiveMetric, setStacActiveMetric] = useState<"requests" | "rate" | "clients" | "searches">("requests");
  const [titilerActiveMetric, setTitilerActiveMetric] = useState<"renders" | "rate" | "layers">("renders");
  const [tipgActiveMetric, setTipgActiveMetric] = useState<"queries" | "rate" | "collections">("queries");
  const [fileBrowserActiveMetric, setFileBrowserActiveMetric] = useState<"downloads" | "files">("downloads");
  const [matomoActiveMetric, setMatomoActiveMetric] = useState<"visits" | "pageviews" | "visitors" | "events">("visits");

  const fetchData = useCallback(async () => {
    try {
      const res = await getAnalyticsTelemetry(undefined, "24h");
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

  const handleStacRangeChange = (newRange: "24h" | "30d") => setStacTimeRange(newRange);
  const handleTitilerRangeChange = (newRange: "24h" | "30d") => setTitilerTimeRange(newRange);
  const handleTipgRangeChange = (newRange: "24h" | "30d") => setTipgTimeRange(newRange);
  const handleFileBrowserRangeChange = (newRange: "24h" | "30d") => setFileBrowserTimeRange(newRange);

  const handleConfirmClearHistoric = async () => {
    setClearingHistoric(true);
    try {
      const res = await clearHistoricTelemetry(true, 30, "analytics");
      if (res.success) {
        toast.success(`Analytics cold data deleted (${res.deletedCount} files). Re-sync initiated!`);
        setClearModalOpen(false);
        setClearingHistoric(false);
        fetchData();
      } else {
        toast.error(res.reason || "Failed to clear analytics cold storage");
        setClearingHistoric(false);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to clear analytics cold data");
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
    const filename = `analytics-report-${selectedQuarter.replace(/\s+/g, "-").toLowerCase()}.md`;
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
    const filename = `analytics-report-${selectedQuarter.replace(/\s+/g, "-").toLowerCase()}.html`;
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

  // Deployed service detection from Kubernetes API
  const isStacDeployed = data?.deployedServices?.stac ?? false;
  const isTitilerDeployed = data?.deployedServices?.titiler ?? false;
  const isTipgDeployed = data?.deployedServices?.tipg ?? false;
  const isMatomoDeployed = data?.deployedServices?.matomo ?? false;
  const isFileBrowserDeployed = data?.deployedServices?.fileBrowser ?? false;
  const isEoapiDeployed = data?.deployedServices?.eoapi ?? (isStacDeployed || isTitilerDeployed || isTipgDeployed);

  // --- STAC (eoapi-stac) Analytics ---
  const stacAnalytics = data?.trends?.stacAnalytics;
  const stacItems = items.filter((i) => i.app_type === "eoapi-stac");
  const isStacActive = isStacDeployed || (stacAnalytics?.overview?.totalRequests || 0) > 0 || stacItems.some((i) => (i.request_count || 0) > 0);

  const stacCollectionCounts: Record<string, number> = {};
  let stacSearches = 0;
  let stacCreates = 0;
  let stacUpdates = 0;
  let stacDeletes = 0;
  let stacCatalogBrowsing = 0;

  for (const i of stacItems) {
    const count = i.request_count || 0;
    if (i.event_category === "collection_access") {
      const colName = i.event_name || i.endpoint.replace(/^\/(?:(?:api\/)?stac\/)?collections\//, "").split("/")[0];
      stacCollectionCounts[colName] = (stacCollectionCounts[colName] || 0) + count;
      if (i.method === "POST" || i.event_action === "POST") stacCreates += count;
      if (i.method === "PUT" || i.method === "PATCH" || i.event_action === "PUT") stacUpdates += count;
      if (i.method === "DELETE" || i.event_action === "DELETE") stacDeletes += count;
    } else if (i.event_category === "search" || i.endpoint.includes("/search")) {
      stacSearches += count;
    } else if (i.event_category === "catalog_browse" || i.endpoint.includes("/collections") || i.endpoint === "/") {
      stacCatalogBrowsing += count;
    }
  }

  const topStacCollections = Object.entries(stacCollectionCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([collection, count]) => ({ collection, count }));

  const mostAccessedStacCollection = topStacCollections[0]?.collection || "None";
  const totalStacMutations = stacCreates + stacUpdates + stacDeletes;
  const totalCollectionQueries = Object.values(stacCollectionCounts).reduce((acc, c) => acc + c, 0);

  // Grafana-aligned STAC metrics & fallbacks
  const stacOverview = stacAnalytics?.overview || {
    totalRequests: summary.byAppType?.["eoapi-stac"]?.total_requests || totalCollectionQueries + stacSearches,
    avgReqPerMin: Number(((summary.byAppType?.["eoapi-stac"]?.total_requests || totalCollectionQueries + stacSearches) / (stacTimeRange === "30d" ? 43200 : 1440)).toFixed(2)),
    uniqueClients: 0,
    searchRequests: stacSearches,
    clientErrors4xx: 0,
    serverErrors5xx: 0
  };

  const stacTimeseries = stacAnalytics?.timeseries || [];
  const stac24hTopCollections = stacAnalytics?.topCollections && stacAnalytics.topCollections.length > 0
    ? stacAnalytics.topCollections
    : topStacCollections.map((c) => ({ collection: c.collection, requests: c.count }));

  const stac30dCollectionsMap: Record<string, number> = {};
  for (const d of dailyHistory) {
    if (d.stac?.collections) {
      for (const [col, c] of Object.entries(d.stac.collections)) {
        stac30dCollectionsMap[col] = (stac30dCollectionsMap[col] || 0) + Number(c || 0);
      }
    }
  }
  if (data?.trends?.topCollections) {
    for (const c of data.trends.topCollections) {
      stac30dCollectionsMap[c.collection] = Math.max(stac30dCollectionsMap[c.collection] || 0, c.count || c.requests || 0);
    }
  }
  for (const c of stac24hTopCollections) {
    stac30dCollectionsMap[c.collection] = (stac30dCollectionsMap[c.collection] || 0) + (c.requests || 0);
  }
  const stac30dTopCollections = Object.entries(stac30dCollectionsMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([collection, requests]) => ({ collection, requests }));

  const stacTopCollections = stacTimeRange === "30d"
    ? (stac30dTopCollections.length > 0 ? stac30dTopCollections : stac24hTopCollections)
    : stac24hTopCollections;

  const stacTopClients = stacAnalytics?.topClients || [];
  const stacHttpMethods = stacAnalytics?.httpMethods && stacAnalytics.httpMethods.length > 0
    ? stacAnalytics.httpMethods
    : [
        ...(totalCollectionQueries > 0 ? [{ method: "GET", count: totalCollectionQueries }] : []),
        ...(stacCreates > 0 ? [{ method: "POST", count: stacCreates }] : []),
        ...(stacUpdates > 0 ? [{ method: "PUT", count: stacUpdates }] : []),
        ...(stacDeletes > 0 ? [{ method: "DELETE", count: stacDeletes }] : [])
      ];

  const stacTopPaths = stacAnalytics?.topPaths || [];
  const stacErrors = stacAnalytics?.errors || [];

  const stac30dTotal = dailyHistory.reduce(
    (acc, d) =>
      acc +
      (d.stac?.searches || 0) +
      (d.stac?.collectionItems || 0) +
      (d.stac?.singleItem || 0) +
      (d.stac?.collectionMetadata || 0) +
      (d.stac?.collectionsList || 0),
    0
  ) || stacOverview.totalRequests;

  const stac30dSearches = dailyHistory.reduce(
    (acc, d) => acc + (d.stac?.searches || 0),
    0
  ) || stacOverview.searchRequests;

  const stacDailyTrendData = dailyHistory.map((d) => ({
    time: d.label,
    date: d.date,
    timestamp: d.timestamp,
    search: d.stac?.searches || 0,
    collectionItems: d.stac?.collectionItems || 0,
    singleItem: d.stac?.singleItem || 0,
    collectionMetadata: d.stac?.collectionMetadata || 0,
    collectionsList: d.stac?.collectionsList || 0,
    total:
      (d.stac?.searches || 0) +
      (d.stac?.collectionItems || 0) +
      (d.stac?.singleItem || 0) +
      (d.stac?.collectionMetadata || 0) +
      (d.stac?.collectionsList || 0)
  }));

  // --- TiTiler (eoapi-titiler) Analytics ---
  const titilerAnalytics = data?.trends?.titilerAnalytics;
  const titilerItems = items.filter((i) => i.app_type === "eoapi-titiler");
  const isTitilerActive = isTitilerDeployed || (titilerAnalytics?.overview?.totalRenders || 0) > 0 || titilerItems.some((i) => (i.request_count || 0) > 0);
  const titilerLayerCounts: Record<string, number> = {};
  let titilerRenders = 0;

  for (const i of titilerItems) {
    const count = i.request_count || 0;
    const layer = i.event_name || i.endpoint.replace("/collections/", "").replace("/tiles/", "");
    if (layer && layer !== "tiles" && layer !== "items" && layer !== "collections") {
      titilerLayerCounts[layer] = (titilerLayerCounts[layer] || 0) + count;
    }
    titilerRenders += count;
  }

  const titiler24hTopLayers = (titilerAnalytics?.topLayers && titilerAnalytics.topLayers.length > 0)
    ? titilerAnalytics.topLayers
    : Object.entries(titilerLayerCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([layer, count]) => ({ layer, count }));

  const titiler30dLayersMap: Record<string, number> = {};
  for (const d of dailyHistory) {
    if (d.titiler?.layers) {
      for (const [l, c] of Object.entries(d.titiler.layers)) {
        titiler30dLayersMap[l] = (titiler30dLayersMap[l] || 0) + Number(c || 0);
      }
    }
  }
  for (const l of titiler24hTopLayers) {
    titiler30dLayersMap[l.layer] = (titiler30dLayersMap[l.layer] || 0) + (l.count || 0);
  }
  const titiler30dTopLayers = Object.entries(titiler30dLayersMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([layer, count]) => ({ layer, count }));

  const activeTitilerLayers = titilerTimeRange === "30d"
    ? (titiler30dTopLayers.length > 0 ? titiler30dTopLayers : titiler24hTopLayers)
    : titiler24hTopLayers;
  const topTitilerLayers = activeTitilerLayers;

  const titilerOverview = titilerAnalytics?.overview || {
    totalRenders: titilerRenders,
    avgReqPerMin: Number((titilerRenders / (titilerTimeRange === "30d" ? 43200 : 1440)).toFixed(2)),
    activeLayers: topTitilerLayers.length
  };
  const titilerTimeseries = titilerAnalytics?.timeseries || [];
  const titiler30dTotal = dailyHistory.reduce(
    (acc, d) => acc + (d.titiler?.renders || 0),
    0
  ) || titilerOverview.totalRenders;

  // --- TiPg (eoapi-tipg) Analytics ---
  const tipgAnalytics = data?.trends?.tipgAnalytics;
  const tipgItems = items.filter((i) => i.app_type === "eoapi-tipg");
  const isTipgActive = isTipgDeployed || (tipgAnalytics?.overview?.totalQueries || 0) > 0 || tipgItems.some((i) => (i.request_count || 0) > 0);
  const tipgCollectionCounts: Record<string, number> = {};
  let tipgFeatureQueries = 0;

  for (const i of tipgItems) {
    const count = i.request_count || 0;
    const col = i.event_name || i.endpoint.replace("/collections/", "");
    if (col && col !== "collections" && col !== "items" && col !== "conformance") {
      tipgCollectionCounts[col] = (tipgCollectionCounts[col] || 0) + count;
    }
    tipgFeatureQueries += count;
  }

  const tipg24hTopColls = (tipgAnalytics?.topCollections && tipgAnalytics.topCollections.length > 0)
    ? tipgAnalytics.topCollections
    : Object.entries(tipgCollectionCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([collection, count]) => ({ collection, count }));

  const tipg30dCollsMap: Record<string, number> = {};
  for (const d of dailyHistory) {
    if (d.tipg?.collections) {
      for (const [col, c] of Object.entries(d.tipg.collections)) {
        tipg30dCollsMap[col] = (tipg30dCollsMap[col] || 0) + Number(c || 0);
      }
    }
  }
  for (const c of tipg24hTopColls) {
    tipg30dCollsMap[c.collection] = (tipg30dCollsMap[c.collection] || 0) + (c.count || 0);
  }
  const tipg30dTopColls = Object.entries(tipg30dCollsMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([collection, count]) => ({ collection, count }));

  const activeTipgColls = tipgTimeRange === "30d"
    ? (tipg30dTopColls.length > 0 ? tipg30dTopColls : tipg24hTopColls)
    : tipg24hTopColls;
  const topTipgCollections = activeTipgColls;

  const tipgOverview = tipgAnalytics?.overview || {
    totalQueries: tipgFeatureQueries,
    avgReqPerMin: Number((tipgFeatureQueries / (tipgTimeRange === "30d" ? 43200 : 1440)).toFixed(2)),
    activeCollections: topTipgCollections.length
  };
  const tipgTimeseries = tipgAnalytics?.timeseries || [];
  const tipg30dTotal = dailyHistory.reduce(
    (acc, d) => acc + (d.tipg?.queries || 0),
    0
  ) || tipgOverview.totalQueries;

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

  const fileBrowser24hFilesMap: Record<string, number> = {};
  for (const item of fileBrowserItems) {
    const key = item.event_name || item.endpoint.replace(/^\//, "");
    fileBrowser24hFilesMap[key] = (fileBrowser24hFilesMap[key] || 0) + (item.request_count || 0);
  }
  const fileBrowser24hTopFiles = Object.entries(fileBrowser24hFilesMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([key, count]) => ({ key, count }));

  const fileBrowser30dTopFiles = (data?.trends?.fileBrowser?.topFiles || []).slice(0, 10);

  const topPresignedFiles = fileBrowserTimeRange === "30d"
    ? fileBrowser30dTopFiles
    : fileBrowser24hTopFiles;

  const uniqueFiles = Object.keys(allFilesMap).length;
  const topPresignedFile = topPresignedFiles[0]?.key || "None";
  const totalPresignedAll =
    data?.trends?.fileBrowser?.totalPresigned && data.trends.fileBrowser.totalPresigned > totalPresignedToday
      ? data.trends.fileBrowser.totalPresigned
      : Object.values(allFilesMap).reduce((a, b) => a + b, 0) || totalPresignedToday;

  const displayDownloads = fileBrowserTimeRange === "30d" ? (totalPresignedAll || totalPresignedToday) : totalPresignedToday;
  const displayUniqueFiles = fileBrowserTimeRange === "30d" ? uniqueFiles : fileBrowser24hTopFiles.length;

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

  const displayVisits = matomoTimeRange === "30d" ? (total30dVisits || liveVisits) : liveVisits;
  const displayPageviews = matomoTimeRange === "30d" ? (total30dPageviews || livePageviews) : livePageviews;
  const displayUniqueVisitors = matomoTimeRange === "30d" ? (total30dUniqueVisitors || liveUniqVisitors) : liveUniqVisitors;
  const displayEvents = matomoTimeRange === "30d" ? (total30dEvents || liveEvents) : liveEvents;

  const isMatomoConfigured =
    isMatomoDeployed ||
    total30dVisits > 0 ||
    total30dPageviews > 0 ||
    total30dEvents > 0 ||
    matomoPoints.length > 0 ||
    matomoItems.length > 0;

  const isMatomoActive = isMatomoConfigured;

  // Separate 24h vs 30d top visited pages
  const livePagesMap: Record<string, number> = {};
  for (const i of matomoItems.filter((i) => i.event_category === "pageview")) {
    const url = i.event_name || i.endpoint || "/";
    livePagesMap[url] = (livePagesMap[url] || 0) + (i.request_count || 0);
  }
  const liveTopVisitedPages = Object.entries(livePagesMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([url, hits]) => ({ url, hits }));

  const topVisitedPages = matomoTimeRange === "30d"
    ? matomoTopPages
    : liveTopVisitedPages;

  // Separate 24h vs 30d top custom events
  const liveEventsMap: Record<string, number> = {};
  for (const i of matomoItems.filter((i) => i.event_category === "custom_event")) {
    const cat = i.event_name || "event";
    liveEventsMap[cat] = (liveEventsMap[cat] || 0) + (i.request_count || 0);
  }
  const liveTopEvents = Object.entries(liveEventsMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([category, count]) => ({ category, count }));

  const topCustomEvents = matomoTimeRange === "30d"
    ? matomoTopEvents
    : liveTopEvents;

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

  const isEoapiSuiteActive = isEoapiDeployed || isStacActive || isTitilerActive || isTipgActive;

  // Active services count based on all detected/active services in the workspace
  const activeServicesCount =
    (isEoapiSuiteActive ? 1 : 0) +
    (isMatomoActive ? 1 : 0) +
    (isFileBrowserActive ? 1 : 0);

  // Auto-collapse eoapi block if no services are running in this namespace
  useEffect(() => {
    if (!isEoapiSuiteActive) {
      setEoapiCollapsed(true);
    } else {
      setEoapiCollapsed(false);
    }
  }, [isEoapiSuiteActive]);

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
              <h3 className="text-2xl font-bold text-gray-900 mt-1">{activeServicesCount || summary.activeApps || 1} Services</h3>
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
                    ? ((stacOverview.totalRequests || 0) + titilerOverview.totalRenders + tipgOverview.totalQueries) > 0
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-blue-100 text-blue-800"
                    : "bg-gray-100 text-gray-600"
                }`}
              >
                {isEoapiSuiteActive
                  ? ((stacOverview.totalRequests || 0) + titilerOverview.totalRenders + tipgOverview.totalQueries) > 0
                    ? "Active Ingress"
                    : "Deployed & Online (Idle)"
                  : "Suite Inactive in Workspace"}
              </span>
              <button
                type="button"
                onClick={() => setEoapiCollapsed(!eoapiCollapsed)}
                className="inline-flex items-center space-x-1 text-xs text-blue-800 hover:text-blue-900 bg-white px-2.5 py-1 rounded border border-blue-200 shadow-2xs font-medium ml-1 transition-colors"
              >
                <span>{eoapiCollapsed ? "Expand Suite" : "Collapse Suite"}</span>
                {eoapiCollapsed ? <ChevronDownIcon className="h-3.5 w-3.5" /> : <ChevronUpIcon className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {!eoapiCollapsed && (
            <div className="space-y-5">
              {/* 1. STAC API (eoapi-stac) Block */}
              <div className="space-y-3 bg-white p-4 rounded-xl border border-blue-100 shadow-2xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#004170]" />
                    <h3 className="text-sm font-bold text-gray-900">STAC Metadata Catalog (eoapi-stac)</h3>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                      isStacActive
                        ? stacOverview.totalRequests > 0 ? "bg-emerald-100 text-emerald-800" : "bg-blue-50 text-blue-800"
                        : "bg-gray-100 text-gray-500"
                    }`}>
                      {isStacActive ? (stacOverview.totalRequests > 0 ? "Active Ingress" : "Online (Idle)") : "Not Deployed"}
                    </span>
                  </div>
                  <div className="flex items-center space-x-2">
                    {isStacActive && (
                      <button
                        type="button"
                        onClick={() => setStacCollapsed(!stacCollapsed)}
                        className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded transition-colors"
                        title={stacCollapsed ? "Expand STAC Section" : "Collapse STAC Section"}
                      >
                        {stacCollapsed ? <ChevronDownIcon className="h-4 w-4" /> : <ChevronUpIcon className="h-4 w-4" />}
                      </button>
                    )}
                  </div>
                </div>

                {!isStacActive ? (
                  <div className="border border-dashed border-gray-200 rounded-lg p-3.5 flex items-center justify-between bg-gray-50/50">
                    <p className="text-xs text-gray-500">
                      {isStacDeployed
                        ? "STAC catalog service is running and ready in this namespace. Waiting for catalog requests."
                        : "STAC metadata catalog is not deployed in this workspace namespace."}
                    </p>
                    <span className="text-xs px-2 py-0.5 rounded font-medium bg-gray-100 text-gray-500">
                      {isStacDeployed ? "Online (Idle)" : "Not Deployed"}
                    </span>
                  </div>
                ) : !stacCollapsed && (
                  <div className="relative space-y-3 pt-1">

                    {/* Integrated Compact Stat Bar + Time Range Toggle */}
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-50/90 p-2 rounded-lg border border-gray-200">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => setStacActiveMetric("requests")}
                          className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded transition-all cursor-pointer font-medium ${
                            stacActiveMetric === "requests"
                              ? "bg-white text-gray-900 shadow-xs border border-gray-300 ring-2 ring-blue-500/20 font-bold"
                              : "bg-transparent text-gray-600 hover:bg-white hover:text-gray-900 border border-transparent"
                          }`}
                          title="Display Requests on chart"
                        >
                          <span className={stacActiveMetric === "requests" ? "text-gray-700 font-semibold" : "text-gray-500"}>Requests:</span>
                          <span className="font-bold text-[#004170]">
                            {(stacTimeRange === "30d" ? stac30dTotal : stacOverview.totalRequests).toLocaleString()}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setStacActiveMetric("rate")}
                          className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded transition-all cursor-pointer font-medium ${
                            stacActiveMetric === "rate"
                              ? "bg-white text-gray-900 shadow-xs border border-gray-300 ring-2 ring-blue-500/20 font-bold"
                              : "bg-transparent text-gray-600 hover:bg-white hover:text-gray-900 border border-transparent"
                          }`}
                          title="Display Avg Rate on chart"
                        >
                          <span className={stacActiveMetric === "rate" ? "text-gray-700 font-semibold" : "text-gray-500"}>Avg Rate:</span>
                          <span className="font-bold text-cyan-700">
                            {(stacTimeRange === "30d" ? stac30dTotal / 43200 : stacOverview.avgReqPerMin).toFixed(2)}/min
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setStacActiveMetric("clients")}
                          className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded transition-all cursor-pointer font-medium ${
                            stacActiveMetric === "clients"
                              ? "bg-white text-gray-900 shadow-xs border border-gray-300 ring-2 ring-blue-500/20 font-bold"
                              : "bg-transparent text-gray-600 hover:bg-white hover:text-gray-900 border border-transparent"
                          }`}
                          title="Display Unique Clients on chart"
                        >
                          <span className={stacActiveMetric === "clients" ? "text-gray-700 font-semibold" : "text-gray-500"}>Unique Clients:</span>
                          <span className="font-bold text-indigo-700">{stacTopClients.length || stacOverview.uniqueClients}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setStacActiveMetric("searches")}
                          className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded transition-all cursor-pointer font-medium ${
                            stacActiveMetric === "searches"
                              ? "bg-white text-gray-900 shadow-xs border border-gray-300 ring-2 ring-blue-500/20 font-bold"
                              : "bg-transparent text-gray-600 hover:bg-white hover:text-gray-900 border border-transparent"
                          }`}
                          title="Display /search queries on chart"
                        >
                          <span className={stacActiveMetric === "searches" ? "text-gray-700 font-semibold" : "text-gray-500"}>/search:</span>
                          <span className="font-bold text-purple-700">
                            {(stacTimeRange === "30d" ? stacDailyTrendData.reduce((acc, d) => acc + (d.search || 0), 0) : stacOverview.searchRequests).toLocaleString()}
                          </span>
                        </button>
                      </div>

                      <div className="flex items-center space-x-2">
                        <div className="inline-flex rounded-md shadow-2xs border border-gray-300 bg-white p-0.5">
                          <button
                            type="button"
                            onClick={() => handleStacRangeChange("24h")}
                            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                              stacTimeRange === "24h"
                                ? "bg-[#004170] text-white shadow-2xs font-semibold"
                                : "text-gray-600 hover:text-gray-900"
                            }`}
                          >
                            24h
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStacRangeChange("30d")}
                            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                              stacTimeRange === "30d"
                                ? "bg-[#004170] text-white shadow-2xs font-semibold"
                                : "text-gray-600 hover:text-gray-900"
                            }`}
                          >
                            30d
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Chart Container based on active metric & range */}
                    <div className="h-56 w-full pt-1">
                      {stacActiveMetric === "requests" && (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={stacTimeRange === "24h" ? stacTimeseries : stacDailyTrendData}
                            margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={35} />
                            <Tooltip />
                            <Legend wrapperStyle={{ fontSize: 10, paddingTop: 4 }} />
                            <Bar dataKey="search" name="search" stackId="a" fill={ENDPOINT_COLORS.search} />
                            <Bar dataKey="collectionItems" name="collection items" stackId="a" fill={ENDPOINT_COLORS.collectionItems} />
                            <Bar dataKey="singleItem" name="single item" stackId="a" fill={ENDPOINT_COLORS.singleItem} />
                            <Bar dataKey="collectionMetadata" name="collection metadata" stackId="a" fill={ENDPOINT_COLORS.collectionMetadata} />
                            <Bar dataKey="collectionsList" name="collections list" stackId="a" fill={ENDPOINT_COLORS.collectionsList} />
                          </BarChart>
                        </ResponsiveContainer>
                      )}
                      {stacActiveMetric === "rate" && (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={stacTimeRange === "24h"
                              ? stacTimeseries.map(d => ({ time: d.time, rate: Number(((d.search + d.collectionItems + d.singleItem + d.collectionMetadata + d.collectionsList) / 60).toFixed(2)) }))
                              : stacDailyTrendData.map(d => ({ time: d.time, rate: Number((d.total / 1440).toFixed(2)) }))
                            }
                            margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                            <YAxis tick={{ fontSize: 10 }} width={35} />
                            <Tooltip />
                            <Bar dataKey="rate" name="Avg Rate (req/min)" fill="#0284c7" radius={[3, 3, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      )}
                      {stacActiveMetric === "clients" && (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={stacTopClients.slice(0, 10).map(c => ({ name: c.client, requests: c.requests }))}
                            margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={35} />
                            <Tooltip />
                            <Bar dataKey="requests" name="Client Requests" fill="#6366f1" radius={[3, 3, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      )}
                      {stacActiveMetric === "searches" && (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={stacTimeRange === "24h"
                              ? stacTimeseries.map(d => ({ time: d.time, searches: d.search }))
                              : stacDailyTrendData.map(d => ({ time: d.time, searches: d.search }))
                            }
                            margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={35} />
                            <Tooltip />
                            <Bar dataKey="searches" name="Search Queries" fill="#8b5cf6" radius={[3, 3, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      )}
                    </div>

                {/* 3. WHO AND WHAT: Top Collections, Top Clients, and Top Requested Paths */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center space-x-2">
                      <span className="text-xs font-bold text-gray-700 uppercase tracking-wider">Top Access Breakdown</span>
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                        stacTimeRange === "30d" ? "bg-purple-100 text-purple-800 border border-purple-200" : "bg-blue-100 text-blue-800 border border-blue-200"
                      }`}>
                        {stacTimeRange === "30d" ? "30d" : "24h"}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {/* Top Collections */}
                    <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm space-y-3">
                      <div className="flex justify-between items-center border-b border-gray-100 pb-2">
                        <div className="flex items-center space-x-1.5">
                          <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">Top Collections</h4>
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            stacTimeRange === "30d" ? "bg-purple-50 text-purple-700" : "bg-blue-50 text-blue-700"
                          }`}>
                            {stacTimeRange === "30d" ? "30d" : "24h"}
                          </span>
                        </div>
                        <span className="text-[11px] text-gray-400">{stacTopCollections.length} active</span>
                      </div>
                      <div className="overflow-x-auto max-h-56 overflow-y-auto">
                        {stacTopCollections.length > 0 ? (
                          <table className="min-w-full text-xs">
                            <tbody className="divide-y divide-gray-100">
                              {stacTopCollections.map((c, idx) => {
                                const maxReq = stacTopCollections[0]?.requests || 1;
                                const pct = Math.round((c.requests / maxReq) * 100);
                                return (
                                  <tr key={idx} className="hover:bg-gray-50">
                                    <td className="py-1.5 pr-2 font-mono text-gray-800 truncate max-w-[130px]" title={c.collection}>
                                      {c.collection}
                                    </td>
                                    <td className="py-1.5 pl-2 text-right">
                                      <div className="flex items-center justify-end space-x-2">
                                        <div className="w-16 bg-gray-100 rounded-full h-1.5 overflow-hidden hidden sm:block">
                                          <div className="bg-[#004170] h-1.5 rounded-full" style={{ width: `${pct}%` }} />
                                        </div>
                                        <span className="font-bold text-gray-700 min-w-[28px]">{c.requests.toLocaleString()}</span>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        ) : (
                          <p className="text-xs text-gray-400 py-6 text-center">No collection accesses in this period</p>
                        )}
                      </div>
                    </div>

                  {/* Top Clients */}
                  <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm space-y-3">
                    <div className="flex justify-between items-center border-b border-gray-100 pb-2">
                      <div className="flex items-center space-x-1.5">
                        <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">Top Clients</h4>
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          stacTimeRange === "30d" ? "bg-purple-50 text-purple-700" : "bg-blue-50 text-blue-700"
                        }`}>
                          {stacTimeRange === "30d" ? "30d" : "24h"}
                        </span>
                      </div>
                      <span className="text-[11px] text-gray-400">{stacTopClients.length} IPs</span>
                    </div>
                    <div className="overflow-x-auto max-h-56 overflow-y-auto">
                      {stacTopClients.length > 0 ? (
                        <table className="min-w-full text-xs">
                          <tbody className="divide-y divide-gray-100">
                            {stacTopClients.map((cl, idx) => {
                              const maxReq = stacTopClients[0]?.requests || 1;
                              const pct = Math.round((cl.requests / maxReq) * 100);
                              return (
                                <tr key={idx} className="hover:bg-gray-50">
                                  <td className="py-1.5 pr-2 font-mono text-gray-800 truncate max-w-[130px]" title={cl.client}>
                                    {cl.client}
                                  </td>
                                  <td className="py-1.5 pl-2 text-right">
                                    <div className="flex items-center justify-end space-x-2">
                                      <div className="w-16 bg-gray-100 rounded-full h-1.5 overflow-hidden hidden sm:block">
                                        <div className="bg-cyan-600 h-1.5 rounded-full" style={{ width: `${pct}%` }} />
                                      </div>
                                      <span className="font-bold text-gray-700 min-w-[28px]">{cl.requests.toLocaleString()}</span>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      ) : (
                        <p className="text-xs text-gray-400 py-6 text-center">No client logs recorded</p>
                      )}
                    </div>
                  </div>

                  {/* Top Requested Paths */}
                  <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm space-y-3">
                    <div className="flex justify-between items-center border-b border-gray-100 pb-2">
                      <div className="flex items-center space-x-1.5">
                        <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">Top Requested Paths</h4>
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          stacTimeRange === "30d" ? "bg-purple-50 text-purple-700" : "bg-blue-50 text-blue-700"
                        }`}>
                          {stacTimeRange === "30d" ? "30d" : "24h"}
                        </span>
                      </div>
                      <span className="text-[11px] text-gray-400">Endpoints</span>
                    </div>
                    <div className="overflow-x-auto max-h-56 overflow-y-auto">
                      {stacTopPaths.length > 0 ? (
                        <table className="min-w-full text-xs">
                          <tbody className="divide-y divide-gray-100">
                            {stacTopPaths.map((p, idx) => (
                              <tr key={idx} className="hover:bg-gray-50">
                                <td className="py-1.5 pr-1 font-mono text-gray-800 truncate max-w-[140px]" title={p.path}>
                                  <span className="font-semibold text-blue-700 mr-1">[{p.method}]</span>
                                  {p.path}
                                </td>
                                <td className="py-1.5 pl-1 text-right font-bold text-gray-700">
                                  {p.requests.toLocaleString()}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <p className="text-xs text-gray-400 py-6 text-center">No path access events recorded</p>
                      )}
                    </div>
                  </div>
                </div>
                </div>

                {/* 4. Clickable Mutations Card for Cold Storage Trend */}
                <div
                  onClick={() => setStacMutationsModalOpen(true)}
                  className="bg-white p-3.5 rounded-lg border border-purple-200 hover:border-purple-300 shadow-sm flex items-center justify-between cursor-pointer group transition-all"
                >
                  <div className="flex items-center space-x-3">
                    <div className="p-2 bg-purple-100 text-purple-700 rounded-lg">
                      <PlusCircleIcon className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-gray-900 group-hover:text-purple-700 transition-colors">
                        Catalog Collection Mutations (Cold Parquet Storage)
                      </h4>
                      <p className="text-[11px] text-gray-500">
                        {totalStacMutations} total mutations ({stacCreates} creates, {stacUpdates} updates, {stacDeletes} deletes) across historical partitions
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-1 text-xs text-purple-600 font-semibold group-hover:underline">
                    <span>30-Day Trend &amp; Evolution</span>
                    <ChevronRightIcon className="h-4 w-4" />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2. TiTiler (eoapi-titiler) Block */}
          {!isTitilerActive ? (
            <div className="border border-dashed border-gray-200 rounded-xl p-4 flex items-center justify-between bg-white shadow-2xs">
              <div className="flex items-center space-x-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#00a3e0]" />
                <div>
                  <h3 className="text-sm font-bold text-gray-900">Dynamic Raster Tile Engine (eoapi-titiler)</h3>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {isTitilerDeployed
                      ? "TiTiler dynamic raster engine is running and ready in this namespace. Waiting for tile rendering requests."
                      : "TiTiler dynamic raster engine is not deployed in this workspace namespace."}
                  </p>
                </div>
              </div>
              <span className="text-xs px-2.5 py-1 rounded font-medium bg-gray-100 text-gray-500">
                {isTitilerDeployed ? "Online (Idle)" : "Not Deployed"}
              </span>
            </div>
          ) : (
            <MetricChartCard
              title="Dynamic Raster Tile Engine (eoapi-titiler)"
              subtitle="Cloud-optimized GeoTIFF & raster map tile generation"
              iconColor="#00a3e0"
              badge={{
                text: titilerOverview.totalRenders > 0 ? "Active Ingress" : "Online (Idle)",
                variant: titilerOverview.totalRenders > 0 ? "success" : "info"
              }}
              summaryCount={titilerOverview.totalRenders.toLocaleString()}
              summaryLabel="renders"
              isCollapsed={titilerCollapsed}
              onCollapseChange={setTitilerCollapsed}
              hasRangeToggle={true}
              timeRange={titilerTimeRange}
              onTimeRangeChange={setTitilerTimeRange}
              metrics={[
                { id: "renders", label: "Tile Renders", value: (titilerTimeRange === "30d" ? titiler30dTotal : titilerOverview.totalRenders).toLocaleString(), color: "#00a3e0" },
                { id: "rate", label: "Avg Rate", value: `${(titilerTimeRange === "30d" ? titiler30dTotal / 43200 : titilerOverview.avgReqPerMin).toFixed(2)}/min`, color: "#0284c7" },
                { id: "layers", label: "Active Layers", value: titilerOverview.activeLayers, color: "#6366f1" }
              ]}
              activeMetric={titilerActiveMetric}
              onSelectMetric={(m) => setTitilerActiveMetric(m as any)}
              borderClassName="border-cyan-100"
              bottomContent={
                <div className="bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs space-y-2 pt-1">
                  <div className="flex justify-between items-center border-b border-gray-100 pb-1.5">
                    <div className="flex items-center space-x-2">
                      <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">Top Rendered Layers</h4>
                      <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        titilerTimeRange === "30d" ? "bg-purple-100 text-purple-800 border border-purple-200" : "bg-blue-100 text-blue-800 border border-blue-200"
                      }`}>
                        {titilerTimeRange === "30d" ? "30d" : "24h"}
                      </span>
                    </div>
                    <span className="text-[11px] text-gray-400">{activeTitilerLayers.length} layers</span>
                  </div>
                  <div className="overflow-x-auto max-h-48 overflow-y-auto">
                    {activeTitilerLayers.length > 0 ? (
                      <table className="min-w-full text-xs">
                        <tbody className="divide-y divide-gray-100">
                          {activeTitilerLayers.map((l, idx) => {
                            const maxVal = activeTitilerLayers[0]?.count || 1;
                            const pct = Math.round((l.count / maxVal) * 100);
                            return (
                              <tr key={idx} className="hover:bg-gray-50">
                                <td className="py-1 pr-2 font-mono text-gray-800 truncate max-w-[130px]" title={l.layer}>
                                  {l.layer}
                                </td>
                                <td className="py-1 pl-2 text-right">
                                  <div className="flex items-center justify-end space-x-2">
                                    <div className="w-16 bg-gray-100 rounded-full h-1.5 overflow-hidden hidden sm:block">
                                      <div className="bg-cyan-500 h-1.5 rounded-full" style={{ width: `${pct}%` }} />
                                    </div>
                                    <span className="font-bold text-gray-700 min-w-[28px]">{l.count.toLocaleString()}</span>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    ) : (
                      <p className="text-xs text-gray-400 py-6 text-center">No raster layers rendered in this period</p>
                    )}
                  </div>
                </div>
              }
            >
              <div className="h-48 w-full pt-1">
                {titilerActiveMetric === "renders" && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={titilerTimeRange === "24h"
                        ? titilerTimeseries
                        : dailyHistory.map(d => ({ time: d.label, renders: d.titiler?.renders || 0 }))
                      }
                      margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={30} />
                      <Tooltip />
                      <Bar dataKey="renders" name="Tile Renders" fill="#00a3e0" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
                {titilerActiveMetric === "rate" && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={titilerTimeRange === "24h"
                        ? titilerTimeseries.map(d => ({ time: d.time, rate: Number((d.renders / 60).toFixed(2)) }))
                        : dailyHistory.map(d => ({ time: d.label, rate: Number(((d.titiler?.renders || 0) / 1440).toFixed(2)) }))
                      }
                      margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} width={30} />
                      <Tooltip />
                      <Bar dataKey="rate" name="Avg Rate (renders/min)" fill="#0284c7" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
                {titilerActiveMetric === "layers" && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={activeTitilerLayers.slice(0, 10).map(l => ({ name: l.layer, renders: l.count }))}
                      margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={30} />
                      <Tooltip />
                      <Bar dataKey="renders" name="Layer Renders" fill="#6366f1" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </MetricChartCard>
          )}

          {/* 3. TiPg (eoapi-tipg) Block */}
          {!isTipgActive ? (
            <div className="border border-dashed border-gray-200 rounded-xl p-4 flex items-center justify-between bg-white shadow-2xs">
              <div className="flex items-center space-x-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]" />
                <div>
                  <h3 className="text-sm font-bold text-gray-900">OGC Vector Features Engine (eoapi-tipg)</h3>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {isTipgDeployed
                      ? "TiPg vector features API is running and ready in this namespace. Waiting for vector queries."
                      : "TiPg vector features API is not deployed in this workspace namespace."}
                  </p>
                </div>
              </div>
              <span className="text-xs px-2.5 py-1 rounded font-medium bg-gray-100 text-gray-500">
                {isTipgDeployed ? "Online (Idle)" : "Not Deployed"}
              </span>
            </div>
          ) : (
            <MetricChartCard
              title="OGC Vector Features Engine (eoapi-tipg)"
              subtitle="PostGIS OGC API Features vector querying & collections"
              iconColor="#10b981"
              badge={{
                text: tipgOverview.totalQueries > 0 ? "Active Ingress" : "Online (Idle)",
                variant: tipgOverview.totalQueries > 0 ? "success" : "info"
              }}
              summaryCount={tipgOverview.totalQueries.toLocaleString()}
              summaryLabel="queries"
              isCollapsed={tipgCollapsed}
              onCollapseChange={setTipgCollapsed}
              hasRangeToggle={true}
              timeRange={tipgTimeRange}
              onTimeRangeChange={setTipgTimeRange}
              metrics={[
                { id: "queries", label: "Queries", value: (tipgTimeRange === "30d" ? tipg30dTotal : tipgOverview.totalQueries).toLocaleString(), color: "#10b981" },
                { id: "rate", label: "Avg Rate", value: `${(tipgTimeRange === "30d" ? tipg30dTotal / 43200 : tipgOverview.avgReqPerMin).toFixed(2)}/min`, color: "#0284c7" },
                { id: "collections", label: "Active Collections", value: tipgOverview.activeCollections, color: "#0d9488" }
              ]}
              activeMetric={tipgActiveMetric}
              onSelectMetric={(m) => setTipgActiveMetric(m as any)}
              borderClassName="border-emerald-100"
              bottomContent={
                <div className="bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs space-y-2 pt-1">
                  <div className="flex justify-between items-center border-b border-gray-100 pb-1.5">
                    <div className="flex items-center space-x-2">
                      <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">Top Vector Collections</h4>
                      <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        tipgTimeRange === "30d" ? "bg-purple-100 text-purple-800 border border-purple-200" : "bg-blue-100 text-blue-800 border border-blue-200"
                      }`}>
                        {tipgTimeRange === "30d" ? "30d" : "24h"}
                      </span>
                    </div>
                    <span className="text-[11px] text-gray-400">{activeTipgColls.length} collections</span>
                  </div>
                  <div className="overflow-x-auto max-h-48 overflow-y-auto">
                    {activeTipgColls.length > 0 ? (
                      <table className="min-w-full text-xs">
                        <tbody className="divide-y divide-gray-100">
                          {activeTipgColls.map((c, idx) => {
                            const maxVal = activeTipgColls[0]?.count || 1;
                            const pct = Math.round((c.count / maxVal) * 100);
                            return (
                              <tr key={idx} className="hover:bg-gray-50">
                                <td className="py-1 pr-2 font-mono text-gray-800 truncate max-w-[130px]" title={c.collection}>
                                  {c.collection}
                                </td>
                                <td className="py-1 pl-2 text-right">
                                  <div className="flex items-center justify-end space-x-2">
                                    <div className="w-16 bg-gray-100 rounded-full h-1.5 overflow-hidden hidden sm:block">
                                      <div className="bg-emerald-500 h-1.5 rounded-full" style={{ width: `${pct}%` }} />
                                    </div>
                                    <span className="font-bold text-gray-700 min-w-[28px]">{c.count.toLocaleString()}</span>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    ) : (
                      <p className="text-xs text-gray-400 py-6 text-center">No vector queries in this period</p>
                    )}
                  </div>
                </div>
              }
            >
              <div className="h-48 w-full pt-1">
                {tipgActiveMetric === "queries" && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={tipgTimeRange === "24h"
                        ? tipgTimeseries
                        : dailyHistory.map(d => ({ time: d.label, queries: d.tipg?.queries || 0 }))
                      }
                      margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={30} />
                      <Tooltip />
                      <Bar dataKey="queries" name="Feature Queries" fill="#10b981" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
                {tipgActiveMetric === "rate" && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={tipgTimeRange === "24h"
                        ? tipgTimeseries.map(d => ({ time: d.time, rate: Number((d.queries / 60).toFixed(2)) }))
                        : dailyHistory.map(d => ({ time: d.label, rate: Number(((d.tipg?.queries || 0) / 1440).toFixed(2)) }))
                      }
                      margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} width={30} />
                      <Tooltip />
                      <Bar dataKey="rate" name="Avg Rate (queries/min)" fill="#0284c7" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
                {tipgActiveMetric === "collections" && (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={activeTipgColls.slice(0, 10).map(c => ({ name: c.collection, queries: c.count }))}
                      margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={30} />
                      <Tooltip />
                      <Bar dataKey="queries" name="Queries" fill="#0d9488" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </MetricChartCard>
          )}
        </div>
      )}
    </div>
  )}

      {/* ============================================================ */}
      {/* --- VISUAL GROUP: S3 FILE BROWSER & PUBLIC SHARING --- */}
      {/* ============================================================ */}
      {!isFileBrowserActive ? (
        <div className="border border-dashed border-gray-200 bg-white rounded-xl p-4 flex items-center justify-between shadow-2xs">
          <div className="flex items-center space-x-2.5">
            <div className="p-1.5 bg-gray-100 rounded-lg text-gray-400">
              <FolderIcon className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900">S3 File Browser &amp; Public Downloads (workspace-ui)</h3>
              <p className="text-xs text-gray-400 mt-0.5">
                No presigned file access events logged by the workspace-ui container in this namespace.
              </p>
            </div>
          </div>
          <span className="text-xs px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-medium">
            Idle / No Shares
          </span>
        </div>
      ) : (
        <MetricChartCard
          title="S3 File Browser & Public Downloads (workspace-ui)"
          subtitle="Tracking public file downloads and presigned URL accesses for bucket files"
          iconColor="#f97316"
          icon={<FolderIcon className="h-4 w-4" />}
          badge={{
            text: isFileBrowserActive ? "Active Sharing" : "Idle / No Shares",
            variant: isFileBrowserActive ? "success" : "neutral"
          }}
          summaryCount={totalPresignedAll.toLocaleString()}
          summaryLabel="downloads"
          isCollapsed={fileBrowserCollapsed}
          onCollapseChange={setFileBrowserCollapsed}
          hasRangeToggle={true}
          timeRange={fileBrowserTimeRange}
          onTimeRangeChange={setFileBrowserTimeRange}
          metrics={[
            { id: "downloads", label: "Downloads", value: displayDownloads.toLocaleString(), color: "#ea580c" },
            { id: "files", label: "Unique Files", value: displayUniqueFiles.toLocaleString(), color: "#6366f1" }
          ]}
          activeMetric={fileBrowserActiveMetric}
          onSelectMetric={(m) => setFileBrowserActiveMetric(m as any)}
          borderClassName="border-orange-200"
          bottomContent={
            <div className="bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs space-y-2 pt-1">
              <div className="flex justify-between items-center border-b border-gray-100 pb-1.5">
                <div className="flex items-center space-x-2">
                  <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">Most Accessed Public Files</h4>
                  <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    fileBrowserTimeRange === "30d" ? "bg-purple-100 text-purple-800 border border-purple-200" : "bg-blue-100 text-blue-800 border border-blue-200"
                  }`}>
                    {fileBrowserTimeRange === "30d" ? "30d" : "24h"}
                  </span>
                </div>
                <span className="text-[11px] text-gray-400 font-mono">{topPresignedFiles.length} files</span>
              </div>
              <div className="overflow-x-auto max-h-48 overflow-y-auto">
                {topPresignedFiles.length > 0 ? (
                  <table className="min-w-full text-xs">
                    <thead>
                      <tr className="border-b border-gray-100 text-gray-500 text-[11px]">
                        <th className="py-1 text-left">S3 Key / File Path</th>
                        <th className="py-1 text-right">Downloads</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {topPresignedFiles.map((f, idx) => (
                        <tr key={idx} className="hover:bg-gray-50">
                          <td className="py-1.5 pr-2 font-mono text-gray-800 truncate max-w-[200px]" title={f.key}>{f.key}</td>
                          <td className="py-1.5 pl-2 text-right font-bold text-orange-600">{f.count.toLocaleString()} downloads</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="text-xs text-gray-400 py-6 text-center">
                    No public files accessed in the {fileBrowserTimeRange === "30d" ? "past 30 days" : "last 24 hours"}.
                  </p>
                )}
              </div>
            </div>
          }
        >
          <div className="h-44 w-full pt-1">
            {fileBrowserActiveMetric === "downloads" ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={fileBrowserTimeRange === "24h"
                    ? (fileBrowserItems.length > 0
                        ? fileBrowserItems.map(i => ({ time: i.event_name || i.endpoint.split("/").pop() || "file", downloads: i.request_count || 0 }))
                        : [{ time: "today", downloads: totalPresignedToday }])
                    : fileBrowserPoints}
                  margin={{ top: 5, right: 20, left: 0, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={35} />
                  <Tooltip />
                  <Bar dataKey="downloads" name="Presigned Downloads" fill="#f97316" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topPresignedFiles.slice(0, 10).map(f => ({ name: f.key.split("/").pop() || f.key, count: f.count }))} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={35} />
                  <Tooltip />
                  <Bar dataKey="count" name="Accesses" fill="#6366f1" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </MetricChartCard>
      )}

      {/* ============================================================ */}
      {/* --- VISUAL GROUP: MATOMO SPA USER ANALYTICS --- */}
      {/* ============================================================ */}
      {!isMatomoActive ? (
        <div className="border border-dashed border-gray-200 bg-white rounded-xl p-4 flex items-center justify-between shadow-2xs">
          <div className="flex items-center space-x-2.5">
            <div className="p-1.5 bg-gray-100 rounded-lg text-gray-400">
              <ChartPieIcon className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900">Web Analytics &amp; User Events (Matomo SPA)</h3>
              <p className="text-xs text-gray-400 mt-0.5">
                No MATOMO_URL or MATOMO_TOKEN_AUTH configured for this workspace. Client-side tracking is idle.
              </p>
            </div>
          </div>
          <span className="text-xs px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-medium">
            Not Configured
          </span>
        </div>
      ) : (
        <MetricChartCard
          title="Web Analytics & User Events (Matomo SPA)"
          subtitle="Client-side SPA user interactions, pageviews, and custom workflow triggers"
          iconColor="#8b5cf6"
          icon={<ChartPieIcon className="h-4 w-4" />}
          badge={{
            text: isMatomoActive ? "Active Tracking" : "Inactive in Workspace",
            variant: isMatomoActive ? "success" : "neutral"
          }}
          summaryCount={displayVisits.toLocaleString()}
          summaryLabel="visits"
          isCollapsed={matomoCollapsed}
          onCollapseChange={setMatomoCollapsed}
          hasRangeToggle={true}
          timeRange={matomoTimeRange}
          onTimeRangeChange={setMatomoTimeRange}
          metrics={[
            { id: "visits", label: "Visits", value: displayVisits.toLocaleString(), color: "#8b5cf6" },
            { id: "pageviews", label: "Pageviews", value: displayPageviews.toLocaleString(), color: "#3b82f6" },
            { id: "visitors", label: "Unique Visitors", value: displayUniqueVisitors.toLocaleString(), color: "#10b981" },
            { id: "events", label: "Custom Events", value: displayEvents.toLocaleString(), color: "#f59e0b" }
          ]}
          activeMetric={matomoActiveMetric}
          onSelectMetric={(m) => setMatomoActiveMetric(m as any)}
          borderClassName="border-purple-200"
          bottomContent={
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              {/* Top 10 Visited Pages */}
              <div className="bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs space-y-2">
                <div className="flex justify-between items-center border-b border-gray-100 pb-1.5">
                  <div className="flex items-center space-x-2">
                    <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">Top Visited Pages / Paths</h4>
                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      matomoTimeRange === "30d" ? "bg-purple-100 text-purple-800 border border-purple-200" : "bg-blue-100 text-blue-800 border border-blue-200"
                    }`}>
                      {matomoTimeRange === "30d" ? "30d" : "24h"}
                    </span>
                  </div>
                  <span className="text-[11px] text-gray-400">{topVisitedPages.length} pages</span>
                </div>
                {topVisitedPages.length > 0 ? (
                  <div className="overflow-x-auto max-h-48 overflow-y-auto">
                    <table className="min-w-full text-xs">
                      <thead>
                        <tr className="border-b border-gray-100 text-gray-500 text-[11px]">
                          <th className="py-1 text-left">URL Path</th>
                          <th className="py-1 text-right">Pageviews</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {topVisitedPages.map((p, idx) => (
                          <tr key={idx} className="hover:bg-gray-50">
                            <td className="py-1.5 pr-2 font-mono text-gray-800 truncate max-w-xs">{p.url}</td>
                            <td className="py-1.5 pl-2 text-right text-blue-600 font-bold">{p.hits.toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 py-4 text-center">
                    No pageviews recorded in the {matomoTimeRange === "30d" ? "past 30 days" : "last 24 hours"}.
                  </p>
                )}
              </div>

              {/* Top Custom Events */}
              <div className="bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs space-y-2">
                <div className="flex justify-between items-center border-b border-gray-100 pb-1.5">
                  <div className="flex items-center space-x-2">
                    <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">Top Custom Events</h4>
                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      matomoTimeRange === "30d" ? "bg-purple-100 text-purple-800 border border-purple-200" : "bg-blue-100 text-blue-800 border border-blue-200"
                    }`}>
                      {matomoTimeRange === "30d" ? "30d" : "24h"}
                    </span>
                  </div>
                  <span className="text-[11px] text-gray-400">{topCustomEvents.length} types</span>
                </div>
                {topCustomEvents.length > 0 ? (
                  <div className="overflow-x-auto max-h-48 overflow-y-auto">
                    <table className="min-w-full text-xs">
                      <thead>
                        <tr className="border-b border-gray-100 text-gray-500 text-[11px]">
                          <th className="py-1 text-left">Category / Label</th>
                          <th className="py-1 text-right">Triggers</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {topCustomEvents.map((e, idx) => (
                          <tr key={idx} className="hover:bg-gray-50">
                            <td className="py-1.5 pr-2 text-gray-800 font-medium truncate max-w-xs">{e.category}</td>
                            <td className="py-1.5 pl-2 text-right text-purple-700 font-bold">{e.count.toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 py-4 text-center">
                    No custom events recorded in the {matomoTimeRange === "30d" ? "past 30 days" : "last 24 hours"}.
                  </p>
                )}
              </div>
            </div>
          }
        >
          <div className="h-44 w-full pt-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={matomoTimeRange === "24h"
                  ? (liveVisits > 0 || livePageviews > 0 || liveEvents > 0
                      ? [{ time: "today", visits: liveVisits, pageviews: livePageviews, uniqueVisitors: liveUniqVisitors, events: liveEvents }]
                      : [])
                  : matomoPoints}
                margin={{ top: 5, right: 20, left: 0, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={35} />
                <Tooltip />
                {matomoActiveMetric === "visits" && (
                  <>
                    <Bar dataKey="visits" name="Visits" fill="#8b5cf6" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="uniqueVisitors" name="Unique Visitors" fill="#10b981" radius={[3, 3, 0, 0]} />
                  </>
                )}
                {matomoActiveMetric === "pageviews" && (
                  <Bar dataKey="pageviews" name="Pageviews" fill="#3b82f6" radius={[3, 3, 0, 0]} />
                )}
                {matomoActiveMetric === "visitors" && (
                  <Bar dataKey="uniqueVisitors" name="Unique Visitors" fill="#10b981" radius={[3, 3, 0, 0]} />
                )}
                {matomoActiveMetric === "events" && (
                  <Bar dataKey="events" name="Custom Events" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </MetricChartCard>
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
