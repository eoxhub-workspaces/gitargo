import React, { useState } from "react";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  PlusCircleIcon,
  ChevronRightIcon
} from "@heroicons/react/24/outline";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from "recharts";

const ENDPOINT_COLORS: Record<string, string> = {
  search: "#8b5cf6",
  collectionItems: "#0284c7",
  singleItem: "#06b6d4",
  collectionMetadata: "#004170",
  collectionsList: "#10b981"
};

export interface StacCardProps {
  isStacDeployed: boolean;
  isStacActive: boolean;
  stacTimeRange: "24h" | "30d";
  onStacRangeChange: (r: "24h" | "30d") => void;
  stacOverview: {
    totalRequests: number;
    avgReqPerMin: number;
    uniqueClients: number;
    searchRequests: number;
  };
  stac30dTotal: number;
  stacTimeseries: any[];
  stacDailyTrendData: any[];
  stacTopCollections: Array<{ collection: string; requests: number }>;
  stacTopClients: Array<{ client: string; requests: number }>;
  stacTopPaths: Array<{ method: string; path: string; requests: number }>;
  totalStacMutations: number;
  stacCreates: number;
  stacUpdates: number;
  stacDeletes: number;
  onOpenMutationsModal: () => void;
}

export const StacCard: React.FC<StacCardProps> = ({
  isStacDeployed,
  isStacActive,
  stacTimeRange,
  onStacRangeChange,
  stacOverview,
  stac30dTotal,
  stacTimeseries,
  stacDailyTrendData,
  stacTopCollections,
  stacTopClients,
  stacTopPaths,
  totalStacMutations,
  stacCreates,
  stacUpdates,
  stacDeletes,
  onOpenMutationsModal
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [activeMetric, setActiveMetric] = useState<
    "requests" | "rate" | "clients" | "searches"
  >("requests");

  if (!isStacActive) {
    return (
      <div className="border border-dashed border-gray-200 rounded-xl p-4 flex items-center justify-between bg-white shadow-2xs">
        <div className="flex items-center space-x-2.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#004170]" />
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              STAC Metadata Catalog (eoapi-stac)
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              {isStacDeployed
                ? "STAC metadata catalog is running and ready in this namespace. Waiting for catalog queries."
                : "STAC metadata service is not deployed in this workspace namespace."}
            </p>
          </div>
        </div>
        <span className="text-xs px-2.5 py-1 rounded font-medium bg-gray-100 text-gray-500">
          {isStacDeployed ? "Online (Idle)" : "Not Deployed"}
        </span>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-2xs p-5 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-gray-100 pb-3">
        <div className="flex items-center space-x-2.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#004170]" />
          <div>
            <div className="flex items-center space-x-2">
              <h3 className="text-sm font-bold text-gray-900">
                STAC Metadata Catalog (eoapi-stac)
              </h3>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                Online (Active)
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              SpatioTemporal Asset Catalog items, searches, collections, and
              catalog mutations
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded transition-colors"
          title={collapsed ? "Expand STAC block" : "Collapse STAC block"}
        >
          {collapsed ? (
            <ChevronDownIcon className="h-4 w-4" />
          ) : (
            <ChevronUpIcon className="h-4 w-4" />
          )}
        </button>
      </div>

      {!collapsed && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-gray-50/90 p-2 rounded-lg border border-gray-200">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setActiveMetric("requests")}
                className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded transition-all cursor-pointer font-medium ${
                  activeMetric === "requests"
                    ? "bg-white text-gray-900 shadow-xs border border-gray-300 ring-2 ring-blue-500/20 font-bold"
                    : "bg-transparent text-gray-600 hover:bg-white hover:text-gray-900 border border-transparent"
                }`}
                title="Display Total Requests breakdown on chart"
              >
                <span
                  className={
                    activeMetric === "requests"
                      ? "text-gray-700 font-semibold"
                      : "text-gray-500"
                  }
                >
                  Requests:
                </span>
                <span className="font-bold text-[#004170]">
                  {(stacTimeRange === "30d"
                    ? stac30dTotal
                    : stacOverview.totalRequests
                  ).toLocaleString()}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveMetric("rate")}
                className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded transition-all cursor-pointer font-medium ${
                  activeMetric === "rate"
                    ? "bg-white text-gray-900 shadow-xs border border-gray-300 ring-2 ring-blue-500/20 font-bold"
                    : "bg-transparent text-gray-600 hover:bg-white hover:text-gray-900 border border-transparent"
                }`}
                title="Display Avg Rate on chart"
              >
                <span
                  className={
                    activeMetric === "rate"
                      ? "text-gray-700 font-semibold"
                      : "text-gray-500"
                  }
                >
                  Avg Rate:
                </span>
                <span className="font-bold text-cyan-700">
                  {(stacTimeRange === "30d"
                    ? stac30dTotal / 43200
                    : stacOverview.avgReqPerMin
                  ).toFixed(2)}
                  /min
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveMetric("clients")}
                className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded transition-all cursor-pointer font-medium ${
                  activeMetric === "clients"
                    ? "bg-white text-gray-900 shadow-xs border border-gray-300 ring-2 ring-blue-500/20 font-bold"
                    : "bg-transparent text-gray-600 hover:bg-white hover:text-gray-900 border border-transparent"
                }`}
                title="Display Unique Clients on chart"
              >
                <span
                  className={
                    activeMetric === "clients"
                      ? "text-gray-700 font-semibold"
                      : "text-gray-500"
                  }
                >
                  Unique Clients:
                </span>
                <span className="font-bold text-indigo-700">
                  {stacTopClients.length || stacOverview.uniqueClients}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveMetric("searches")}
                className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded transition-all cursor-pointer font-medium ${
                  activeMetric === "searches"
                    ? "bg-white text-gray-900 shadow-xs border border-gray-300 ring-2 ring-blue-500/20 font-bold"
                    : "bg-transparent text-gray-600 hover:bg-white hover:text-gray-900 border border-transparent"
                }`}
                title="Display /search queries on chart"
              >
                <span
                  className={
                    activeMetric === "searches"
                      ? "text-gray-700 font-semibold"
                      : "text-gray-500"
                  }
                >
                  /search:
                </span>
                <span className="font-bold text-purple-700">
                  {(stacTimeRange === "30d"
                    ? stacDailyTrendData.reduce(
                        (acc, d) => acc + (d.search || 0),
                        0
                      )
                    : stacOverview.searchRequests
                  ).toLocaleString()}
                </span>
              </button>
            </div>

            <div className="flex items-center space-x-2">
              <div className="inline-flex rounded-md shadow-2xs border border-gray-300 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => onStacRangeChange("24h")}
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
                  onClick={() => onStacRangeChange("30d")}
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

          {/* Chart Container */}
          <div className="h-56 w-full pt-1">
            {activeMetric === "requests" && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={
                    stacTimeRange === "24h"
                      ? stacTimeseries
                      : stacDailyTrendData
                  }
                  margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 10 }}
                    width={35}
                  />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 10, paddingTop: 4 }} />
                  <Bar
                    dataKey="search"
                    name="search"
                    stackId="a"
                    fill={ENDPOINT_COLORS.search}
                  />
                  <Bar
                    dataKey="collectionItems"
                    name="collection items"
                    stackId="a"
                    fill={ENDPOINT_COLORS.collectionItems}
                  />
                  <Bar
                    dataKey="singleItem"
                    name="single item"
                    stackId="a"
                    fill={ENDPOINT_COLORS.singleItem}
                  />
                  <Bar
                    dataKey="collectionMetadata"
                    name="collection metadata"
                    stackId="a"
                    fill={ENDPOINT_COLORS.collectionMetadata}
                  />
                  <Bar
                    dataKey="collectionsList"
                    name="collections list"
                    stackId="a"
                    fill={ENDPOINT_COLORS.collectionsList}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
            {activeMetric === "rate" && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={
                    stacTimeRange === "24h"
                      ? stacTimeseries.map((d) => ({
                          time: d.time,
                          rate: Number(
                            (
                              (d.search +
                                d.collectionItems +
                                d.singleItem +
                                d.collectionMetadata +
                                d.collectionsList) /
                              60
                            ).toFixed(2)
                          )
                        }))
                      : stacDailyTrendData.map((d) => ({
                          time: d.time,
                          rate: Number((d.total / 1440).toFixed(2))
                        }))
                  }
                  margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} width={35} />
                  <Tooltip />
                  <Bar
                    dataKey="rate"
                    name="Avg Rate (req/min)"
                    fill="#0284c7"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
            {activeMetric === "clients" && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={stacTopClients
                    .slice(0, 10)
                    .map((c) => ({ name: c.client, requests: c.requests }))}
                  margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 10 }}
                    width={35}
                  />
                  <Tooltip />
                  <Bar
                    dataKey="requests"
                    name="Client Requests"
                    fill="#6366f1"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
            {activeMetric === "searches" && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={
                    stacTimeRange === "24h"
                      ? stacTimeseries.map((d) => ({
                          time: d.time,
                          searches: d.search
                        }))
                      : stacDailyTrendData.map((d) => ({
                          time: d.time,
                          searches: d.search
                        }))
                  }
                  margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 10 }}
                    width={35}
                  />
                  <Tooltip />
                  <Bar
                    dataKey="searches"
                    name="Search Queries"
                    fill="#8b5cf6"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Top Access Breakdown */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                  Top Access Breakdown
                </span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                    stacTimeRange === "30d"
                      ? "bg-purple-100 text-purple-800 border border-purple-200"
                      : "bg-blue-100 text-blue-800 border border-blue-200"
                  }`}
                >
                  {stacTimeRange === "30d" ? "30d" : "24h"}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Top Collections */}
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-xs space-y-3">
                <div className="flex justify-between items-center border-b border-gray-100 pb-2">
                  <div className="flex items-center space-x-1.5">
                    <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">
                      Top Collections
                    </h4>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        stacTimeRange === "30d"
                          ? "bg-purple-50 text-purple-700"
                          : "bg-blue-50 text-blue-700"
                      }`}
                    >
                      {stacTimeRange === "30d" ? "30d" : "24h"}
                    </span>
                  </div>
                  <span className="text-[11px] text-gray-400">
                    {stacTopCollections.length} active
                  </span>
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
                              <td
                                className="py-1.5 pr-2 font-mono text-gray-800 truncate max-w-[130px]"
                                title={c.collection}
                              >
                                {c.collection}
                              </td>
                              <td className="py-1.5 pl-2 text-right">
                                <div className="flex items-center justify-end space-x-2">
                                  <div className="w-16 bg-gray-100 rounded-full h-1.5 overflow-hidden hidden sm:block">
                                    <div
                                      className="bg-[#004170] h-1.5 rounded-full"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <span className="font-bold text-gray-700 min-w-[28px]">
                                    {c.requests.toLocaleString()}
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-xs text-gray-400 py-6 text-center">
                      No collection accesses in this period
                    </p>
                  )}
                </div>
              </div>

              {/* Top Clients */}
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-xs space-y-3">
                <div className="flex justify-between items-center border-b border-gray-100 pb-2">
                  <div className="flex items-center space-x-1.5">
                    <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">
                      Top Clients
                    </h4>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        stacTimeRange === "30d"
                          ? "bg-purple-50 text-purple-700"
                          : "bg-blue-50 text-blue-700"
                      }`}
                    >
                      {stacTimeRange === "30d" ? "30d" : "24h"}
                    </span>
                  </div>
                  <span className="text-[11px] text-gray-400">
                    {stacTopClients.length} IPs
                  </span>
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
                              <td
                                className="py-1.5 pr-2 font-mono text-gray-800 truncate max-w-[130px]"
                                title={cl.client}
                              >
                                {cl.client}
                              </td>
                              <td className="py-1.5 pl-2 text-right">
                                <div className="flex items-center justify-end space-x-2">
                                  <div className="w-16 bg-gray-100 rounded-full h-1.5 overflow-hidden hidden sm:block">
                                    <div
                                      className="bg-cyan-600 h-1.5 rounded-full"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <span className="font-bold text-gray-700 min-w-[28px]">
                                    {cl.requests.toLocaleString()}
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-xs text-gray-400 py-6 text-center">
                      No client logs recorded
                    </p>
                  )}
                </div>
              </div>

              {/* Top Requested Paths */}
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-xs space-y-3">
                <div className="flex justify-between items-center border-b border-gray-100 pb-2">
                  <div className="flex items-center space-x-1.5">
                    <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">
                      Top Requested Paths
                    </h4>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        stacTimeRange === "30d"
                          ? "bg-purple-50 text-purple-700"
                          : "bg-blue-50 text-blue-700"
                      }`}
                    >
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
                            <td
                              className="py-1.5 pr-1 font-mono text-gray-800 truncate max-w-[140px]"
                              title={p.path}
                            >
                              <span className="font-semibold text-blue-700 mr-1">
                                [{p.method}]
                              </span>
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
                    <p className="text-xs text-gray-400 py-6 text-center">
                      No path access events recorded
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Clickable Mutations Card */}
          <div
            onClick={onOpenMutationsModal}
            className="bg-white p-3.5 rounded-lg border border-purple-200 hover:border-purple-300 shadow-xs flex items-center justify-between cursor-pointer group transition-all"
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
                  {totalStacMutations} total mutations ({stacCreates} creates,{" "}
                  {stacUpdates} updates, {stacDeletes} deletes) across
                  historical partitions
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
  );
};

export default StacCard;
