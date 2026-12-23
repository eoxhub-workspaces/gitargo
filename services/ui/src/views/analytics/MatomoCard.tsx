import React, { useState } from "react";
import { ChartPieIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from "recharts";
import MetricChartCard from "../../components/MetricChartCard";

export interface MatomoCardProps {
  isMatomoActive: boolean;
  timeRange: "24h" | "30d";
  onTimeRangeChange: (r: "24h" | "30d") => void;
  displayVisits: number;
  displayPageviews: number;
  displayUniqueVisitors: number;
  displayEvents: number;
  liveVisits: number;
  livePageviews: number;
  liveUniqVisitors: number;
  liveEvents: number;
  matomoPoints: any[];
  matomoHourlyPoints?: any[];
  topVisitedPages: Array<{ url: string; hits: number }>;
  topCustomEvents: Array<{ category: string; count: number }>;
  matomoSegment?: string;
}

export const MatomoCard: React.FC<MatomoCardProps> = ({
  isMatomoActive,
  timeRange,
  onTimeRangeChange,
  displayVisits,
  displayPageviews,
  displayUniqueVisitors,
  displayEvents,
  liveVisits,
  livePageviews,
  liveUniqVisitors,
  liveEvents,
  matomoPoints,
  matomoHourlyPoints,
  topVisitedPages,
  topCustomEvents,
  matomoSegment
}) => {
  const [activeMetric, setActiveMetric] = useState<
    "visits" | "pageviews" | "visitors" | "events"
  >("visits");
  const [inactiveExpanded, setInactiveExpanded] = useState(false);

  if (!isMatomoActive) {
    if (!inactiveExpanded) {
      return (
        <div className="border border-gray-200 bg-white rounded-xl p-4 shadow-2xs">
          <button
            type="button"
            onClick={() => setInactiveExpanded(true)}
            className="w-full flex items-center justify-between hover:opacity-80 transition-opacity"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2 bg-gray-100 rounded-lg text-gray-500">
                <ChartPieIcon className="h-5 w-5" />
              </div>
              <div className="text-left">
                <div className="flex items-center space-x-2">
                  <h3 className="text-sm font-bold text-gray-700">
                    Web Analytics &amp; User Events (Matomo SPA)
                  </h3>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-gray-200 text-gray-600">
                    Inactive in this workspace
                  </span>
                </div>
                <p className="text-xs text-gray-400 mt-0.5">Click to expand.</p>
              </div>
            </div>
            <div className="flex items-center space-x-1 text-xs text-gray-500 font-medium">
              <span>Click to expand</span>
              <ChevronRightIcon className="h-4 w-4 text-gray-400" />
            </div>
          </button>
        </div>
      );
    }

    return (
      <div className="border border-dashed border-gray-200 bg-white rounded-xl p-4 flex items-center justify-between shadow-2xs">
        <div className="flex items-center space-x-2.5">
          <div className="p-1.5 bg-gray-100 rounded-lg text-gray-400">
            <ChartPieIcon className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              Web Analytics &amp; User Events (Matomo SPA)
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Matomo Analytics Not Configured. No MATOMO_URL or
              MATOMO_TOKEN_AUTH configured for this workspace. Client-side
              tracking is idle.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setInactiveExpanded(false)}
          className="text-xs px-2.5 py-1 rounded bg-gray-100 text-gray-500 font-medium hover:bg-gray-200 transition-colors"
        >
          Collapse
        </button>
      </div>
    );
  }

  return (
    <MetricChartCard
      title="Web Analytics & User Events (Matomo SPA)"
      subtitle={
        matomoSegment
          ? `Segment: ${matomoSegment} • Client-side SPA user interactions and pageviews`
          : "Client-side SPA user interactions, pageviews, and custom workflow triggers"
      }
      iconColor="#8b5cf6"
      icon={<ChartPieIcon className="h-4 w-4" />}
      badge={{
        text: matomoSegment
          ? "Segment Active"
          : isMatomoActive
            ? "Active Tracking"
            : "Inactive in Workspace",
        variant: isMatomoActive ? "success" : "neutral"
      }}
      summaryCount={displayVisits.toLocaleString()}
      summaryLabel="visits"
      hasRangeToggle
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      metrics={[
        {
          id: "visits",
          label: "Visits",
          value: displayVisits.toLocaleString(),
          color: "#8b5cf6"
        },
        {
          id: "pageviews",
          label: "Pageviews",
          value: displayPageviews.toLocaleString(),
          color: "#3b82f6"
        },
        {
          id: "visitors",
          label: "Unique Visitors",
          value: displayUniqueVisitors.toLocaleString(),
          color: "#10b981"
        },
        {
          id: "events",
          label: "Custom Events",
          value: displayEvents.toLocaleString(),
          color: "#f59e0b"
        }
      ]}
      activeMetric={activeMetric}
      onSelectMetric={(m) => setActiveMetric(m as any)}
      borderClassName="border-purple-200"
      bottomContent={
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          {/* Top 10 Visited Pages */}
          <div className="bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs space-y-2">
            <div className="flex justify-between items-center border-b border-gray-100 pb-1.5">
              <div className="flex items-center space-x-2">
                <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">
                  Top Visited Pages / Paths
                </h4>
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    timeRange === "30d"
                      ? "bg-purple-100 text-purple-800 border border-purple-200"
                      : "bg-blue-100 text-blue-800 border border-blue-200"
                  }`}
                >
                  {timeRange === "30d" ? "30d" : "24h"}
                </span>
              </div>
              <span className="text-[11px] text-gray-400">
                {topVisitedPages.length} pages
              </span>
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
                        <td className="py-1.5 pr-2 font-mono text-gray-800 truncate max-w-xs">
                          {p.url}
                        </td>
                        <td className="py-1.5 pl-2 text-right text-blue-600 font-bold">
                          {p.hits.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-gray-400 py-4 text-center">
                No pageviews recorded in the{" "}
                {timeRange === "30d" ? "past 30 days" : "last 24 hours"}.
              </p>
            )}
          </div>

          {/* Top Custom Events */}
          <div className="bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs space-y-2">
            <div className="flex justify-between items-center border-b border-gray-100 pb-1.5">
              <div className="flex items-center space-x-2">
                <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">
                  Top Custom Events
                </h4>
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    timeRange === "30d"
                      ? "bg-purple-100 text-purple-800 border border-purple-200"
                      : "bg-blue-100 text-blue-800 border border-blue-200"
                  }`}
                >
                  {timeRange === "30d" ? "30d" : "24h"}
                </span>
              </div>
              <span className="text-[11px] text-gray-400">
                {topCustomEvents.length} types
              </span>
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
                        <td className="py-1.5 pr-2 text-gray-800 font-medium truncate max-w-xs">
                          {e.category}
                        </td>
                        <td className="py-1.5 pl-2 text-right text-purple-700 font-bold">
                          {e.count.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-gray-400 py-4 text-center">
                No custom events recorded in the{" "}
                {timeRange === "30d" ? "past 30 days" : "last 24 hours"}.
              </p>
            )}
          </div>
        </div>
      }
    >
      <div className="h-44 w-full pt-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={
              timeRange === "24h"
                ? matomoHourlyPoints && matomoHourlyPoints.length > 0
                  ? matomoHourlyPoints
                  : []
                : matomoPoints
            }
            margin={{ top: 5, right: 20, left: 0, bottom: 5 }}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="time" tick={{ fontSize: 10 }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={35} />
            <Tooltip />
            {activeMetric === "visits" && (
              <>
                <Bar
                  dataKey="visits"
                  name="Visits"
                  fill="#8b5cf6"
                  radius={[3, 3, 0, 0]}
                />
                <Bar
                  dataKey="uniqueVisitors"
                  name="Unique Visitors"
                  fill="#10b981"
                  radius={[3, 3, 0, 0]}
                />
              </>
            )}
            {activeMetric === "pageviews" && (
              <Bar
                dataKey="pageviews"
                name="Pageviews"
                fill="#3b82f6"
                radius={[3, 3, 0, 0]}
              />
            )}
            {activeMetric === "visitors" && (
              <Bar
                dataKey="uniqueVisitors"
                name="Unique Visitors"
                fill="#10b981"
                radius={[3, 3, 0, 0]}
              />
            )}
            {activeMetric === "events" && (
              <Bar
                dataKey="events"
                name="Custom Events"
                fill="#f59e0b"
                radius={[3, 3, 0, 0]}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </MetricChartCard>
  );
};

export default MatomoCard;
