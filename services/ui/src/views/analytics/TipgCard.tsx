import React, { useState } from "react";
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

export interface TipgCardProps {
  isTipgDeployed: boolean;
  isTipgActive: boolean;
  timeRange: "24h" | "30d";
  onTimeRangeChange: (r: "24h" | "30d") => void;
  tipgOverview: {
    totalQueries: number;
    avgReqPerMin: number;
    activeCollections: number;
  };
  tipg30dTotal: number;
  tipgTimeseries: any[];
  dailyHistory: any[];
  activeTipgColls: Array<{ collection: string; count: number }>;
}

export const TipgCard: React.FC<TipgCardProps> = ({
  isTipgDeployed,
  isTipgActive,
  timeRange,
  onTimeRangeChange,
  tipgOverview,
  tipg30dTotal,
  tipgTimeseries,
  dailyHistory,
  activeTipgColls
}) => {
  const [activeMetric, setActiveMetric] = useState<
    "queries" | "rate" | "collections"
  >("queries");

  if (!isTipgActive) {
    return (
      <div className="border border-dashed border-gray-200 rounded-xl p-4 flex items-center justify-between bg-white shadow-2xs">
        <div className="flex items-center space-x-2.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]" />
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              OGC Vector Features Engine (eoapi-tipg)
            </h3>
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
    );
  }

  const queriesCount =
    timeRange === "30d" ? tipg30dTotal : tipgOverview.totalQueries;

  return (
    <MetricChartCard
      title="OGC Vector Features Engine (eoapi-tipg)"
      subtitle="PostGIS OGC API Features vector querying & collections"
      iconColor="#10b981"
      badge={{
        text: queriesCount > 0 ? "Active Ingress" : "Online (Idle)",
        variant: queriesCount > 0 ? "success" : "info"
      }}
      summaryCount={queriesCount.toLocaleString()}
      summaryLabel="queries"
      hasRangeToggle
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      metrics={[
        {
          id: "queries",
          label: "Queries",
          value: queriesCount.toLocaleString(),
          color: "#10b981"
        },
        {
          id: "rate",
          label: "Avg Rate",
          value: `${(timeRange === "30d" ? tipg30dTotal / 43200 : tipgOverview.avgReqPerMin).toFixed(2)}/min`,
          color: "#0284c7"
        },
        {
          id: "collections",
          label: "Active Collections",
          value: tipgOverview.activeCollections,
          color: "#0d9488"
        }
      ]}
      activeMetric={activeMetric}
      onSelectMetric={(m) => setActiveMetric(m as any)}
      borderClassName="border-emerald-100"
      bottomContent={
        <div className="bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs space-y-2 pt-1">
          <div className="flex justify-between items-center border-b border-gray-100 pb-1.5">
            <div className="flex items-center space-x-2">
              <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">
                Top Vector Collections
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
              {activeTipgColls.length} collections
            </span>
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
                        <td
                          className="py-1 pr-2 font-mono text-gray-800 truncate max-w-[130px]"
                          title={c.collection}
                        >
                          {c.collection}
                        </td>
                        <td className="py-1 pl-2 text-right">
                          <div className="flex items-center justify-end space-x-2">
                            <div className="w-16 bg-gray-100 rounded-full h-1.5 overflow-hidden hidden sm:block">
                              <div
                                className="bg-emerald-500 h-1.5 rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="font-bold text-gray-700 min-w-[28px]">
                              {c.count.toLocaleString()}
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
                No vector queries in this period
              </p>
            )}
          </div>
        </div>
      }
    >
      <div className="h-48 w-full pt-1">
        {activeMetric === "queries" && (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={
                timeRange === "24h"
                  ? tipgTimeseries
                  : dailyHistory.map((d) => ({
                      time: d.label,
                      queries: d.tipg?.queries || 0
                    }))
              }
              margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={30} />
              <Tooltip />
              <Bar
                dataKey="queries"
                name="Feature Queries"
                fill="#10b981"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
        {activeMetric === "rate" && (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={
                timeRange === "24h"
                  ? tipgTimeseries.map((d) => ({
                      time: d.time,
                      rate: Number((d.queries / 60).toFixed(2))
                    }))
                  : dailyHistory.map((d) => ({
                      time: d.label,
                      rate: Number(((d.tipg?.queries || 0) / 1440).toFixed(2))
                    }))
              }
              margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} width={30} />
              <Tooltip />
              <Bar
                dataKey="rate"
                name="Avg Rate (queries/min)"
                fill="#0284c7"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
        {activeMetric === "collections" && (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={activeTipgColls
                .slice(0, 10)
                .map((c) => ({ name: c.collection, queries: c.count }))}
              margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={30} />
              <Tooltip />
              <Bar
                dataKey="queries"
                name="Queries"
                fill="#0d9488"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </MetricChartCard>
  );
};

export default TipgCard;
