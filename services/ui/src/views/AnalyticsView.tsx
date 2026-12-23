import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  getAnalyticsTelemetry,
  clearHistoricTelemetry,
  getAnalyticsQuarterlyReport,
  getCatalogCollections,
  AnalyticsTelemetryResponse,
  AnalyticsReportResponse,
  CatalogCollectionsResponse
} from "../utils/api";
import Spinner from "../components/global/Spinner";
import toast from "react-hot-toast";
import {
  GlobeAltIcon,
  DocumentTextIcon,
  TrashIcon,
  ArrowPathIcon,
  ChevronUpIcon,
  ChevronRightIcon,
  ShieldExclamationIcon,
  ExclamationTriangleIcon
} from "@heroicons/react/24/outline";

// Modals
import ClearHistoricModal from "../components/telemetry/ClearHistoricModal";
import QuarterlyReportModal from "../components/telemetry/QuarterlyReportModal";

// Subcomponents
import AnalyticsHeroCards from "./analytics/AnalyticsHeroCards";
import TrafficShareCard from "./analytics/TrafficShareCard";
import StacCard from "./analytics/StacCard";
import TitilerCard from "./analytics/TitilerCard";
import TipgCard from "./analytics/TipgCard";
import CatalogCollectionsTable from "./analytics/CatalogCollectionsTable";
import FileBrowserCard from "./analytics/FileBrowserCard";
import MatomoCard from "./analytics/MatomoCard";
import RawEventsTable from "./analytics/RawEventsTable";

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

  // Modals state
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportData, setReportData] = useState<AnalyticsReportResponse | null>(
    null
  );
  const [selectedQuarter, setSelectedQuarter] = useState<string>("Q4 2026");

  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearingHistoric, setClearingHistoric] = useState(false);
  const [collectionsData, setCollectionsData] =
    useState<CatalogCollectionsResponse | null>(null);
  const [collectionsLoading, setCollectionsLoading] = useState(false);

  // Collapsible suites
  const [eoapiCollapsed, setEoapiCollapsed] = useState(false);

  // Independent Time Ranges (24h vs 30d)
  const [stacTimeRange, setStacTimeRange] = useState<"24h" | "30d">("24h");
  const [titilerTimeRange, setTitilerTimeRange] = useState<"24h" | "30d">(
    "24h"
  );
  const [tipgTimeRange, setTipgTimeRange] = useState<"24h" | "30d">("24h");
  const [fileBrowserTimeRange, setFileBrowserTimeRange] = useState<
    "24h" | "30d"
  >("24h");
  const [matomoTimeRange, setMatomoTimeRange] = useState<"24h" | "30d">("24h");
  const [authError, setAuthError] = useState<string | null>(null);
  const [disabledError, setDisabledError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setCollectionsLoading(true);
      const [res, cols] = await Promise.all([
        getAnalyticsTelemetry(undefined, "24h"),
        getCatalogCollections().catch(() => null)
      ]);
      setData(res);
      setCollectionsData(cols);
      setAuthError(null);
      setDisabledError(null);
    } catch (err: any) {
      if (err?.response?.status === 403 || err?.response?.status === 401) {
        setAuthError(
          err.response?.data?.message ||
            "Not Authorized: Analytics Dashboard requires an authorized workspace subgroup."
        );
      } else if (err?.response?.status === 404) {
        setDisabledError(
          err.response?.data?.message ||
            "Analytics Dashboard is currently disabled on this instance."
        );
      } else {
        toast.error("Failed to load analytics telemetry data");
      }
    } finally {
      setLoading(false);
      setCollectionsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleConfirmClearHistoric = async () => {
    try {
      setClearingHistoric(true);
      const result = await clearHistoricTelemetry(true, 30, "analytics");
      if (result.success) {
        toast.success(
          `Successfully cleared ${result.deletedCount} telemetry files and triggered live re-archiving`
        );
        setClearModalOpen(false);
        fetchData();
      } else {
        toast.error(`Clear failed: ${result.reason || "Unknown error"}`);
      }
    } catch {
      toast.error("Network error while clearing historic telemetry");
    } finally {
      setClearingHistoric(false);
    }
  };

  const fetchReport = async (quarter: string) => {
    try {
      setReportLoading(true);
      const report = await getAnalyticsQuarterlyReport(undefined, quarter);
      setReportData(report);
      toast.success(`Generated analytics report for ${quarter}`);
    } catch {
      toast.error("Failed to generate quarterly analytics report");
    } finally {
      setReportLoading(false);
    }
  };

  const summary = data?.summary || {
    totalRequests: 0,
    activeApps: 0,
    byAppType: {}
  };
  const items = data?.items || [];
  const dailyHistory = data?.trends?.dailyHistory || [];

  // Deployment detection
  const isStacDeployed = data?.deployedServices?.stac ?? false;
  const isTitilerDeployed = data?.deployedServices?.titiler ?? false;
  const isTipgDeployed = data?.deployedServices?.tipg ?? false;
  const isMatomoDeployed = data?.deployedServices?.matomo ?? false;
  const isEoapiDeployed =
    data?.deployedServices?.eoapi ??
    (isStacDeployed || isTitilerDeployed || isTipgDeployed);

  // --- STAC Analytics ---
  const stacAnalytics = (data?.trends as any)?.stacAnalytics;
  const stacItems = items.filter((i) => i.app_type === "eoapi-stac");
  const isStacActive =
    isStacDeployed ||
    (stacAnalytics?.overview?.totalRequests || 0) > 0 ||
    stacItems.some((i) => (i.request_count || 0) > 0);

  const stacCollectionCounts: Record<string, number> = {};
  let stacCreates = 0;
  let stacUpdates = 0;
  let stacDeletes = 0;

  for (const i of stacItems) {
    const count = i.request_count || 0;
    if (i.event_category === "collection_access") {
      const colName =
        i.event_name ||
        i.endpoint
          .replace(/^\/(?:(?:api\/)?stac\/)?collections\//, "")
          .split("/")[0];
      stacCollectionCounts[colName] =
        (stacCollectionCounts[colName] || 0) + count;
      if (i.method === "POST" || i.event_action === "POST")
        stacCreates += count;
      if (
        i.method === "PUT" ||
        i.method === "PATCH" ||
        i.event_action === "PUT"
      )
        stacUpdates += count;
      if (i.method === "DELETE" || i.event_action === "DELETE")
        stacDeletes += count;
    }
  }

  const topStacCollections24h = Object.entries(stacCollectionCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([collection, requests]) => ({ collection, requests }));

  const stacTopCollections30d: Array<{ collection: string; requests: number }> =
    (data?.trends?.topCollections || stacAnalytics?.topCollections || []).map(
      (c: any) => ({
        collection: c.collection,
        requests: Number(c.requests ?? c.count ?? 0)
      })
    );

  const stacTopCollections =
    stacTimeRange === "30d" && stacTopCollections30d.length > 0
      ? stacTopCollections30d
      : topStacCollections24h.length > 0
        ? topStacCollections24h
        : stacTopCollections30d;

  const totalStacMutations = stacCreates + stacUpdates + stacDeletes;

  const stacOverview = stacAnalytics?.overview || {
    totalRequests:
      summary.byAppType?.["eoapi-stac"]?.total_requests ||
      stacItems.reduce((acc, i) => acc + (i.request_count || 0), 0),
    avgReqPerMin: 0,
    uniqueClients: 1,
    searchRequests: stacItems
      .filter(
        (i) => i.event_category === "search" || i.endpoint.includes("/search")
      )
      .reduce((acc, i) => acc + (i.request_count || 0), 0)
  };

  const stacTimeseries = stacAnalytics?.timeseries || [];
  const stacTopClients = stacAnalytics?.topClients || [];
  const stacTopPaths = stacAnalytics?.topPaths || [];

  const stac30dTotal =
    dailyHistory.reduce(
      (acc, d) =>
        acc +
        (d.stac?.searches || 0) +
        (d.stac?.collectionItems || 0) +
        (d.stac?.singleItem || 0) +
        (d.stac?.collectionMetadata || 0) +
        (d.stac?.collectionsList || 0),
      0
    ) || stacOverview.totalRequests;

  const stacDailyTrendData = dailyHistory.map((d) => ({
    time: d.label,
    date: d.date,
    timestamp: d.timestamp || 0,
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

  // --- TiTiler Analytics ---
  const titilerAnalytics = (data?.trends as any)?.titilerAnalytics;
  const titilerItems = items.filter((i) => i.app_type === "eoapi-titiler");
  const isTitilerActive =
    isTitilerDeployed ||
    (titilerAnalytics?.overview?.totalRenders || 0) > 0 ||
    titilerItems.some((i) => (i.request_count || 0) > 0);

  const titilerLayerCounts: Record<string, number> = {};
  let titilerRenders = 0;
  for (const i of titilerItems) {
    const count = i.request_count || 0;
    const layer =
      i.event_name ||
      i.endpoint.replace("/collections/", "").replace("/tiles/", "");
    if (
      layer &&
      layer !== "tiles" &&
      layer !== "items" &&
      layer !== "collections"
    ) {
      titilerLayerCounts[layer] = (titilerLayerCounts[layer] || 0) + count;
    }
    titilerRenders += count;
  }

  const activeTitilerLayers24h = Object.entries(titilerLayerCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([layer, count]) => ({ layer, count }));

  const titiler30dLayersMap: Record<string, number> = {};
  for (const d of dailyHistory) {
    if (d.titiler?.layers) {
      for (const [l, cnt] of Object.entries(d.titiler.layers)) {
        titiler30dLayersMap[l] = (titiler30dLayersMap[l] || 0) + cnt;
      }
    }
  }
  const activeTitilerLayers30d = Object.entries(titiler30dLayersMap)
    .sort((a, b) => b[1] - a[1])
    .map(([layer, count]) => ({ layer, count }));

  const activeTitilerLayers =
    titilerTimeRange === "30d" && activeTitilerLayers30d.length > 0
      ? activeTitilerLayers30d
      : activeTitilerLayers24h.length > 0
        ? activeTitilerLayers24h
        : activeTitilerLayers30d;

  const titilerOverview = titilerAnalytics?.overview || {
    totalRenders:
      titilerRenders ||
      summary.byAppType?.["eoapi-titiler"]?.total_requests ||
      0,
    avgReqPerMin: 0,
    activeLayers: activeTitilerLayers.length
  };
  const titilerTimeseries = titilerAnalytics?.timeseries || [];
  const titiler30dTotal =
    dailyHistory.reduce((acc, d) => acc + (d.titiler?.renders || 0), 0) ||
    titilerOverview.totalRenders;

  // --- TiPg Analytics ---
  const tipgAnalytics = (data?.trends as any)?.tipgAnalytics;
  const tipgItems = items.filter((i) => i.app_type === "eoapi-tipg");
  const isTipgActive =
    isTipgDeployed ||
    (tipgAnalytics?.overview?.totalQueries || 0) > 0 ||
    tipgItems.some((i) => (i.request_count || 0) > 0);

  const tipgCollCounts: Record<string, number> = {};
  let tipgQueries = 0;
  for (const i of tipgItems) {
    const count = i.request_count || 0;
    const col =
      i.event_name ||
      i.endpoint.replace("/collections/", "").replace("/items", "");
    if (col && col !== "collections" && col !== "items") {
      tipgCollCounts[col] = (tipgCollCounts[col] || 0) + count;
    }
    tipgQueries += count;
  }

  const activeTipgColls24h = Object.entries(tipgCollCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([collection, count]) => ({ collection, count }));

  const tipg30dCollsMap: Record<string, number> = {};
  for (const d of dailyHistory) {
    if (d.tipg?.collections) {
      for (const [col, cnt] of Object.entries(d.tipg.collections)) {
        tipg30dCollsMap[col] = (tipg30dCollsMap[col] || 0) + cnt;
      }
    }
  }
  const activeTipgColls30d = Object.entries(tipg30dCollsMap)
    .sort((a, b) => b[1] - a[1])
    .map(([collection, count]) => ({ collection, count }));

  const activeTipgColls =
    tipgTimeRange === "30d" && activeTipgColls30d.length > 0
      ? activeTipgColls30d
      : activeTipgColls24h.length > 0
        ? activeTipgColls24h
        : activeTipgColls30d;

  const tipgOverview = tipgAnalytics?.overview || {
    totalQueries:
      tipgQueries || summary.byAppType?.["eoapi-tipg"]?.total_requests || 0,
    avgReqPerMin: 0,
    activeCollections: activeTipgColls.length
  };
  const tipgTimeseries = tipgAnalytics?.timeseries || [];
  const tipg30dTotal =
    dailyHistory.reduce((acc, d) => acc + (d.tipg?.queries || 0), 0) ||
    tipgOverview.totalQueries;

  // --- S3 File Browser (workspace-ui) Analytics ---
  const fileBrowserItems = items.filter((i) => i.app_type === "workspace-ui");
  const isFileBrowserActive =
    fileBrowserItems.some((i) => (i.request_count || 0) > 0) ||
    (data?.trends?.fileBrowser?.totalPresigned || 0) > 0;
  const totalPresignedToday = fileBrowserItems.reduce(
    (acc, i) => acc + (i.request_count || 0),
    0
  );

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
    fileBrowser24hFilesMap[key] =
      (fileBrowser24hFilesMap[key] || 0) + (item.request_count || 0);
  }
  const fileBrowser24hTopFiles = Object.entries(fileBrowser24hFilesMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([key, count]) => ({ key, count }));

  const fileBrowser30dTopFiles = (
    data?.trends?.fileBrowser?.topFiles || []
  ).slice(0, 10);

  const topPresignedFiles =
    fileBrowserTimeRange === "30d"
      ? fileBrowser30dTopFiles
      : fileBrowser24hTopFiles;

  const uniqueFiles = Object.keys(allFilesMap).length;
  const totalPresignedAll =
    data?.trends?.fileBrowser?.totalPresigned &&
    data.trends.fileBrowser.totalPresigned > 0
      ? data.trends.fileBrowser.totalPresigned
      : totalPresignedToday;

  const fileBrowserPoints = (data?.trends?.fileBrowser?.points || []).map(
    (p) => ({
      time: p.time,
      date: p.date,
      downloads: p.downloads || 0,
      uniqueFiles: p.uniqueFiles || 0
    })
  );

  const displayDownloads =
    fileBrowserTimeRange === "30d" && fileBrowserPoints.length > 0
      ? fileBrowserPoints.reduce((acc, p) => acc + (p.downloads || 0), 0)
      : totalPresignedToday || totalPresignedAll;

  const displayUniqueFiles =
    fileBrowserTimeRange === "30d" && fileBrowserPoints.length > 0
      ? Math.max(
          ...fileBrowserPoints.map((p) => p.uniqueFiles || 0),
          uniqueFiles
        )
      : Object.keys(fileBrowser24hFilesMap).length || uniqueFiles;

  // --- Matomo SPA Analytics ---
  const matomoItems = items.filter((i) => i.app_type === "matomo-spa");
  const isMatomoActive =
    isMatomoDeployed ||
    matomoItems.some((i) => (i.request_count || 0) > 0) ||
    (data?.trends?.matomo?.totalVisits || 0) > 0;

  let liveVisits = 0;
  let livePageviews = 0;
  let liveEvents = 0;
  const liveUniqIps = new Set<string>();
  const pageMap: Record<string, number> = {};
  const eventMap: Record<string, number> = {};

  for (const item of matomoItems) {
    const count = item.request_count || 0;
    if (item.event_category === "visit" || item.event_action === "visit") {
      liveVisits += count;
      if (item.details_json) {
        try {
          const det = JSON.parse(item.details_json);
          if (det.client_ip) liveUniqIps.add(det.client_ip);
        } catch {
          // ignore
        }
      }
    } else if (
      item.event_category === "pageview" ||
      item.event_action === "pageview"
    ) {
      livePageviews += count;
      const url = item.event_name || item.endpoint;
      pageMap[url] = (pageMap[url] || 0) + count;
    } else {
      liveEvents += count;
      const cat = item.event_category || "custom";
      eventMap[cat] = (eventMap[cat] || 0) + count;
    }
  }

  const liveUniqVisitors = liveUniqIps.size || (liveVisits > 0 ? 1 : 0);

  const topPages24h = Object.entries(pageMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([url, hits]) => ({ url, hits }));

  const topEvents24h = Object.entries(eventMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([category, count]) => ({ category, count }));

  const matomoPoints = (data?.trends?.matomo?.points || []).map((p) => ({
    time: p.time,
    date: p.date,
    visits: p.visits || 0,
    pageviews: p.pageviews || 0,
    uniqueVisitors: p.uniqueVisitors || 0,
    events: p.events || 0
  }));

  const matomoHourlyPoints = useMemo(() => {
    const backendHourly = data?.trends?.matomo?.hourly;
    if (Array.isArray(backendHourly) && backendHourly.length === 24) {
      return backendHourly;
    }

    const hourlyItem = matomoItems.find((i) => i.endpoint === "/hourly");
    if (hourlyItem && hourlyItem.details_json) {
      try {
        const parsed = JSON.parse(hourlyItem.details_json);
        if (Array.isArray(parsed.hourly) && parsed.hourly.length === 24) {
          return parsed.hourly;
        }
      } catch {}
    }

    const currentHour = new Date().getHours();
    return Array.from({ length: 24 }, (_, h) => {
      const isCurrent = h === currentHour;
      return {
        hour: h,
        time: `${String(h).padStart(2, "0")}:00`,
        visits: isCurrent ? liveVisits : 0,
        pageviews: isCurrent ? livePageviews : 0,
        uniqueVisitors: isCurrent ? liveUniqVisitors : 0,
        events: isCurrent ? liveEvents : 0
      };
    });
  }, [
    data?.trends?.matomo?.hourly,
    matomoItems,
    liveVisits,
    livePageviews,
    liveUniqVisitors,
    liveEvents
  ]);

  const topVisitedPages30d = data?.trends?.matomo?.topPages || [];
  const topCustomEvents30d = data?.trends?.matomo?.topEvents || [];

  const topVisitedPages =
    matomoTimeRange === "30d" && topVisitedPages30d.length > 0
      ? topVisitedPages30d
      : topPages24h.length > 0
        ? topPages24h
        : topVisitedPages30d;

  const topCustomEvents =
    matomoTimeRange === "30d" && topCustomEvents30d.length > 0
      ? topCustomEvents30d
      : topEvents24h.length > 0
        ? topEvents24h
        : topCustomEvents30d;

  const displayVisits =
    matomoTimeRange === "30d" && matomoPoints.length > 0
      ? matomoPoints.reduce((acc, p) => acc + (p.visits || 0), 0)
      : liveVisits || data?.trends?.matomo?.totalVisits || 0;

  const displayPageviews =
    matomoTimeRange === "30d" && matomoPoints.length > 0
      ? matomoPoints.reduce((acc, p) => acc + (p.pageviews || 0), 0)
      : livePageviews || data?.trends?.matomo?.totalPageviews || 0;

  const displayUniqueVisitors =
    matomoTimeRange === "30d" && matomoPoints.length > 0
      ? Math.max(
          ...matomoPoints.map((p) => p.uniqueVisitors || 0),
          liveUniqVisitors
        )
      : liveUniqVisitors || data?.trends?.matomo?.totalUniqueVisitors || 0;

  const displayEvents =
    matomoTimeRange === "30d" && matomoPoints.length > 0
      ? matomoPoints.reduce((acc, p) => acc + (p.events || 0), 0)
      : liveEvents || data?.trends?.matomo?.totalEvents || 0;

  // --- Suite status ---
  const isEoapiSuiteActive =
    isStacActive ||
    isTitilerActive ||
    isTipgActive ||
    Boolean(
      collectionsData?.configured && collectionsData.collections.length > 0
    );

  useEffect(() => {
    if (!isEoapiSuiteActive) {
      setEoapiCollapsed(true);
    } else {
      setEoapiCollapsed(false);
    }
  }, [isEoapiSuiteActive]);

  // Total calculated requests
  const totalRequests = useMemo(() => {
    let sum = summary.totalRequests || 0;
    if (dailyHistory.length > 0) {
      const historySum = dailyHistory.reduce(
        (acc, d) => acc + (d.totalRequests || 0),
        0
      );
      if (historySum > sum) sum = historySum;
    }
    return sum;
  }, [summary.totalRequests, dailyHistory]);

  const activeServicesCount =
    (isEoapiSuiteActive ? 1 : 0) +
    (isMatomoActive ? 1 : 0) +
    (isFileBrowserActive ? 1 : 0);

  // Top Resource Target
  const topCollection = stacTopCollections[0]?.collection || "None";
  const topCollectionRequests = stacTopCollections[0]?.requests || 0;

  // Pie chart data
  const appTotals: Record<string, number> = {};
  for (const item of items) {
    appTotals[item.app_type] =
      (appTotals[item.app_type] || 0) + (item.request_count || 0);
  }
  for (const day of dailyHistory) {
    if (day.byAppType) {
      for (const [app, cnt] of Object.entries(day.byAppType)) {
        appTotals[app] = (appTotals[app] || 0) + cnt;
      }
    }
  }
  const chartData = Object.entries(appTotals)
    .filter(([, v]) => v > 0)
    .map(([name, value]) => ({ name, value }));

  if (authError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center">
        <div className="bg-red-50 p-4 rounded-full border border-red-200 mb-4">
          <ShieldExclamationIcon className="w-8 h-8 text-red-600" />
        </div>
        <h2 className="text-xl font-bold text-gray-900 mb-2">Not Authorized</h2>
        <p className="text-gray-600 max-w-md text-sm">{authError}</p>
      </div>
    );
  }

  if (disabledError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center">
        <div className="bg-amber-50 p-4 rounded-full border border-amber-200 mb-4">
          <ExclamationTriangleIcon className="w-8 h-8 text-amber-600" />
        </div>
        <h2 className="text-xl font-bold text-gray-900 mb-2">
          Feature Not Enabled
        </h2>
        <p className="text-gray-600 max-w-md text-sm">{disabledError}</p>
      </div>
    );
  }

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
            <h1 className="text-2xl font-bold text-[#004170]">
              Workspace Analytics Dashboard
            </h1>
            <span className="flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-100 text-[#004170] border border-blue-200">
              <span className="w-2 h-2 mr-1.5 bg-[#004170] rounded-full animate-pulse" />
              Service Access Tracking
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Granular usage tracking across eoAPI geospatial services, S3 file
            browser, and application workflows
          </p>
        </div>

        <div className="flex items-center space-x-3">
          <button
            type="button"
            onClick={fetchData}
            className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-2xs text-xs font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none transition-colors"
          >
            <ArrowPathIcon className="h-4 w-4 mr-1.5 text-gray-500" />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setClearModalOpen(true)}
            className="inline-flex items-center px-3 py-2 border border-rose-200 shadow-2xs text-xs font-medium rounded-md text-rose-700 bg-rose-50 hover:bg-rose-100 focus:outline-none transition-colors"
            title="Clear and re-archive historical cold analytics data stored on S3"
          >
            <TrashIcon className="h-4 w-4 mr-1.5 text-rose-600" />
            Clear Historic Data
          </button>

          <button
            type="button"
            onClick={() => {
              setReportModalOpen(true);
            }}
            className="inline-flex items-center px-3.5 py-2 border border-transparent text-xs font-semibold rounded-md shadow-sm text-white bg-[#004170] hover:bg-[#003155] focus:outline-none transition-colors"
          >
            <DocumentTextIcon className="h-4 w-4 mr-1.5 text-white" />
            Quarterly Report
          </button>
        </div>
      </div>

      {/* Hero Overview Cards */}
      <AnalyticsHeroCards
        totalRequests={totalRequests}
        stacRequests={stac30dTotal}
        activeServicesCount={activeServicesCount}
        topResourceTarget={topCollection}
        topResourceRequests={topCollectionRequests}
        bucketName={data?.coldStorage?.bucket}
        hasColdStorage={Boolean(data?.coldStorage?.enabled)}
      />

      {/* eoAPI Geospatial Services Suite */}
      {eoapiCollapsed ? (
        <div className="border border-gray-200 bg-white rounded-xl p-4 shadow-2xs">
          <button
            type="button"
            onClick={() => setEoapiCollapsed(false)}
            className="w-full flex items-center justify-between hover:opacity-80 transition-opacity"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2 bg-gray-100 rounded-lg text-gray-500">
                <GlobeAltIcon className="h-5 w-5" />
              </div>
              <div className="text-left">
                <div className="flex items-center space-x-2">
                  <h3 className="text-sm font-bold text-gray-700">
                    eoAPI Geospatial Services Suite
                  </h3>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-gray-200 text-gray-600">
                    Inactive in this workspace
                  </span>
                </div>
                <p className="text-xs text-gray-400 mt-0.5">
                  STAC, TiTiler, and TiPg are not running in this namespace.
                  Click to expand.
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
                <h2 className="text-base font-bold text-[#004170]">
                  eoAPI Geospatial Services Suite
                </h2>
                <p className="text-xs text-gray-500">
                  Interconnected cloud-native services: STAC Catalog, TiTiler
                  Dynamic Raster Tiles, and TiPg Vector Features
                </p>
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <span className="text-xs font-semibold px-2.5 py-1 rounded bg-blue-100 text-[#004170] border border-blue-200">
                {isEoapiDeployed ? "Suite Deployed" : "Undeployed"}
              </span>
              <button
                type="button"
                onClick={() => setEoapiCollapsed(true)}
                className="inline-flex items-center space-x-1 text-xs text-blue-800 hover:text-blue-900 bg-white px-2.5 py-1 rounded border border-blue-200 shadow-2xs font-medium ml-1 transition-colors"
              >
                <span>Collapse Suite</span>
                <ChevronUpIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* 1. STAC Metadata Catalog */}
          <StacCard
            isStacDeployed={isStacDeployed}
            isStacActive={isStacActive}
            stacTimeRange={stacTimeRange}
            onStacRangeChange={setStacTimeRange}
            stacOverview={stacOverview}
            stac30dTotal={stac30dTotal}
            stacTimeseries={stacTimeseries}
            stacDailyTrendData={stacDailyTrendData}
            stacTopCollections={stacTopCollections}
            stacTopClients={stacTopClients}
            stacTopPaths={stacTopPaths}
          />

          {/* 2. TiTiler Raster Engine */}
          <TitilerCard
            isTitilerDeployed={isTitilerDeployed}
            isTitilerActive={isTitilerActive}
            timeRange={titilerTimeRange}
            onTimeRangeChange={setTitilerTimeRange}
            titilerOverview={titilerOverview}
            titiler30dTotal={titiler30dTotal}
            titilerTimeseries={titilerTimeseries}
            dailyHistory={dailyHistory}
            activeTitilerLayers={activeTitilerLayers}
          />

          {/* 3. TiPg Vector Features */}
          <TipgCard
            isTipgDeployed={isTipgDeployed}
            isTipgActive={isTipgActive}
            timeRange={tipgTimeRange}
            onTimeRangeChange={setTipgTimeRange}
            tipgOverview={tipgOverview}
            tipg30dTotal={tipg30dTotal}
            tipgTimeseries={tipgTimeseries}
            dailyHistory={dailyHistory}
            activeTipgColls={activeTipgColls}
          />

          {/* 4. Catalog Collections Overview (pgstac DB & external static catalog) */}
          <CatalogCollectionsTable
            data={collectionsData}
            loading={collectionsLoading}
          />
        </div>
      )}

      {/* S3 File Browser */}
      <FileBrowserCard
        isFileBrowserActive={isFileBrowserActive}
        timeRange={fileBrowserTimeRange}
        onTimeRangeChange={setFileBrowserTimeRange}
        totalPresignedAll={totalPresignedAll}
        displayDownloads={displayDownloads}
        displayUniqueFiles={displayUniqueFiles}
        fileBrowserItems={fileBrowserItems}
        totalPresignedToday={totalPresignedToday}
        fileBrowserPoints={fileBrowserPoints}
        topPresignedFiles={topPresignedFiles}
      />

      {/* Matomo Web Analytics */}
      <MatomoCard
        isMatomoActive={isMatomoActive}
        timeRange={matomoTimeRange}
        onTimeRangeChange={setMatomoTimeRange}
        displayVisits={displayVisits}
        displayPageviews={displayPageviews}
        displayUniqueVisitors={displayUniqueVisitors}
        displayEvents={displayEvents}
        liveVisits={liveVisits}
        livePageviews={livePageviews}
        liveUniqVisitors={liveUniqVisitors}
        liveEvents={liveEvents}
        matomoPoints={matomoPoints}
        matomoHourlyPoints={matomoHourlyPoints}
        topVisitedPages={topVisitedPages}
        topCustomEvents={topCustomEvents}
        matomoSegment={data?.deployedServices?.matomoSegment}
      />

      {/* Traffic Share by Application */}
      <TrafficShareCard
        chartData={chartData}
        totalRequests={totalRequests}
        appColors={APP_COLORS}
      />

      {/* Application Access Events Table */}
      <RawEventsTable
        items={items}
        selectedApp={selectedApp}
        onSelectedAppChange={setSelectedApp}
        appColors={APP_COLORS}
        coldStorage={data?.coldStorage}
      />

      {/* Modals */}
      <ClearHistoricModal
        isOpen={clearModalOpen}
        onClose={() => !clearingHistoric && setClearModalOpen(false)}
        onConfirm={handleConfirmClearHistoric}
        loading={clearingHistoric}
        bucketName={data?.coldStorage?.bucket}
        type="analytics"
      />

      <QuarterlyReportModal
        isOpen={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        title="Quarterly Analytics & Service Usage Report"
        type="analytics"
        selectedQuarter={selectedQuarter}
        onQuarterChange={setSelectedQuarter}
        onGenerate={fetchReport}
        loading={reportLoading}
        reportData={reportData}
      />
    </div>
  );
};

export default AnalyticsView;
