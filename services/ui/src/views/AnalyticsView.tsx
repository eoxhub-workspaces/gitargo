import React, { useEffect, useState, useCallback } from "react";
import {
  getAnalyticsTelemetry,
  triggerTelemetryArchiver,
  AnalyticsTelemetryResponse,
  AnalyticsMetricItem
} from "../utils/api";
import Spinner from "../components/global/Spinner";
import toast from "react-hot-toast";
import {
  ChartBarIcon,
  GlobeAltIcon,
  ArrowPathIcon,
  CircleStackIcon,
  CloudArrowUpIcon,
  TagIcon,
  FireIcon,
  CursorArrowRaysIcon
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
  "matomo-spa": "#8b5cf6",
  default: "#64748b"
};

export const AnalyticsView: React.FC = () => {
  const [data, setData] = useState<AnalyticsTelemetryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [selectedApp, setSelectedApp] = useState<string>("all");

  const fetchData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const res = await getAnalyticsTelemetry();
      setData(res);
    } catch (err: any) {
      toast.error(err.message || "Failed to load analytics telemetry");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(() => {
      fetchData(false);
    }, 30000); // 30s auto-refresh
    return () => clearInterval(interval);
  }, [fetchData]);

  const handleArchive = async () => {
    if (data?.coldStorage && !data.coldStorage.enabled) {
      toast("No S3 bucket is configured. Hot telemetry is active, but cold storage saving is disabled.", {
        icon: "ℹ️"
      });
      return;
    }

    setArchiving(true);
    try {
      const res = await triggerTelemetryArchiver(10, false);
      if (res.success === false) {
        toast(res.reason || "Cold storage saving is currently unconfigured.", { icon: "ℹ️" });
      } else {
        toast.success(
          `Archived to S3: ${res.operationsArchived} operations & ${res.analyticsArchived} analytics parquet days.`
        );
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to archive telemetry");
    } finally {
      setArchiving(false);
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
    totalRequests: 0,
    activeApps: 0,
    byAppType: {}
  };

  const items = data?.items || [];
  const filteredItems = selectedApp === "all" ? items : items.filter((i) => i.app_type === selectedApp);

  // Aggregated traffic by app type for Pie Chart
  const appShareData = Object.entries(summary.byAppType).map(([key, val]) => ({
    name: key,
    value: val.total_requests || 1 // minimum 1 for display
  }));

  // Top endpoints across all or selected apps
  const endpointCounts: Record<string, number> = {};
  for (const item of filteredItems) {
    endpointCounts[item.endpoint] = (endpointCounts[item.endpoint] || 0) + (item.request_count || 0);
  }

  const topEndpoints = Object.entries(endpointCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([endpoint, count]) => ({
      endpoint,
      count
    }));

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 overflow-y-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-200 pb-5">
        <div>
          <div className="flex items-center space-x-3">
            <h1 className="text-2xl font-bold text-[#004170]">Workspace Analytics Dashboard</h1>
            <span className="flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-100 text-[#004170] border border-blue-200">
              <span className="w-2 h-2 mr-1.5 bg-[#004170] rounded-full animate-pulse" />
              Hot Telemetry Active
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Usage tracking across eoAPI STAC, TiTiler, TiPg endpoints, and SPA Matomo events
          </p>
        </div>

        <div className="flex items-center space-x-3">
          <button
            onClick={() => fetchData(true)}
            disabled={refreshing}
            className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none transition-colors"
          >
            <ArrowPathIcon className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            onClick={handleArchive}
            disabled={archiving}
            className="inline-flex items-center px-4 py-2 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-[#004170] hover:bg-[#003155] focus:outline-none transition-colors"
          >
            <CloudArrowUpIcon className={`h-4 w-4 mr-2 ${archiving ? "animate-bounce" : ""}`} />
            {archiving ? "Archiving..." : "Archive to Parquet"}
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Total Accesses</p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">{summary.totalRequests.toLocaleString()}</h3>
              <p className="text-xs text-gray-500 mt-1">Recorded daily requests</p>
            </div>
            <div className="p-3 bg-blue-50 text-[#004170] rounded-lg">
              <FireIcon className="h-6 w-6" />
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">eoAPI STAC</p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">
                {(summary.byAppType["eoapi-stac"]?.total_requests || 0).toLocaleString()}
              </h3>
              <p className="text-xs text-gray-500 mt-1">Catalog & search requests</p>
            </div>
            <div className="p-3 bg-cyan-50 text-cyan-600 rounded-lg">
              <GlobeAltIcon className="h-6 w-6" />
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Raster & Vector Tiles</p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">
                {(
                  (summary.byAppType["eoapi-titiler"]?.total_requests || 0) +
                  (summary.byAppType["eoapi-tipg"]?.total_requests || 0)
                ).toLocaleString()}
              </h3>
              <p className="text-xs text-gray-500 mt-1">TiTiler & TiPg accesses</p>
            </div>
            <div className="p-3 bg-emerald-50 text-emerald-600 rounded-lg">
              <ChartBarIcon className="h-6 w-6" />
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Matomo Events</p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">
                {(summary.byAppType["matomo-spa"]?.total_requests || 0).toLocaleString()}
              </h3>
              <p className="text-xs text-gray-500 mt-1">SPA user interactions</p>
            </div>
            <div className="p-3 bg-purple-50 text-purple-600 rounded-lg">
              <CursorArrowRaysIcon className="h-6 w-6" />
            </div>
          </div>
        </div>
      </div>

      {/* Visual Charts: App Share & Top Endpoints */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm">
          <h2 className="text-base font-bold text-gray-900 mb-4">Traffic Share by Application</h2>
          <div className="h-64 w-full flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={appShareData}
                  cx="50%"
                  cy="50%"
                  innerRadius={55}
                  outerRadius={80}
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
                {d.name}
              </span>
            ))}
          </div>
        </div>

        <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm lg:col-span-2">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-base font-bold text-gray-900">Most Accessed Endpoints & Services</h2>
            <select
              value={selectedApp}
              onChange={(e) => setSelectedApp(e.target.value)}
              className="text-xs border-gray-300 rounded-md shadow-sm focus:border-[#004170] focus:ring-[#004170]"
            >
              <option value="all">All Applications</option>
              <option value="eoapi-stac">eoAPI STAC</option>
              <option value="eoapi-titiler">TiTiler</option>
              <option value="eoapi-tipg">TiPg</option>
              <option value="matomo-spa">Matomo SPA</option>
            </select>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topEndpoints} margin={{ top: 10, right: 30, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="endpoint" angle={-20} textAnchor="end" interval={0} tick={{ fontSize: 11 }} />
                <YAxis />
                <Tooltip />
                <Bar dataKey="count" name="Access Count" fill="#004170" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Detailed Telemetry Items Table */}
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-200 flex justify-between items-center">
          <h2 className="text-base font-bold text-gray-900">Application Events & Endpoints</h2>
          <span className="text-xs text-gray-500">Showing {filteredItems.length} metrics records</span>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50 text-gray-600 font-semibold text-xs uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 text-left">Application</th>
                <th className="px-4 py-3 text-left">Endpoint</th>
                <th className="px-4 py-3 text-left">Method / Event</th>
                <th className="px-4 py-3 text-left">Requests</th>
                <th className="px-4 py-3 text-left">Status</th>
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
                  <td className="px-4 py-3 font-mono text-xs text-gray-800">{item.endpoint}</td>
                  <td className="px-4 py-3 text-xs text-gray-600 font-medium">
                    {item.method} ({item.event_action})
                  </td>
                  <td className="px-4 py-3 text-xs font-bold text-gray-900">
                    {item.request_count.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                        item.status_code >= 200 && item.status_code < 400
                          ? "bg-green-100 text-green-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {item.status_code}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500 flex items-center pt-4">
                    <TagIcon className="h-3.5 w-3.5 mr-1 text-gray-400" />
                    {item.event_category}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
    </div>
  );
};

export default AnalyticsView;
