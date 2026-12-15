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

export interface TitilerCardProps {
  isTitilerDeployed: boolean;
  isTitilerActive: boolean;
  timeRange: "24h" | "30d";
  onTimeRangeChange: (r: "24h" | "30d") => void;
  titilerOverview: {
    totalRenders: number;
    avgReqPerMin: number;
    activeLayers: number;
  };
  titiler30dTotal: number;
  titilerTimeseries: any[];
  dailyHistory: any[];
  activeTitilerLayers: Array<{ layer: string; count: number }>;
}

export const TitilerCard: React.FC<TitilerCardProps> = ({
  isTitilerDeployed,
  isTitilerActive,
  timeRange,
  onTimeRangeChange,
  titilerOverview,
  titiler30dTotal,
  titilerTimeseries,
  dailyHistory,
  activeTitilerLayers
}) => {
  const [activeMetric, setActiveMetric] = useState<
    "renders" | "rate" | "layers"
  >("renders");

  if (!isTitilerActive) {
    return (
      <div className="border border-dashed border-gray-200 rounded-xl p-4 flex items-center justify-between bg-white shadow-2xs">
        <div className="flex items-center space-x-2.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#00a3e0]" />
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              Dynamic Raster Tile Engine (eoapi-titiler)
            </h3>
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
    );
  }

  const rendersCount =
    timeRange === "30d" ? titiler30dTotal : titilerOverview.totalRenders;

  return (
    <MetricChartCard
      title="Dynamic Raster Tile Engine (eoapi-titiler)"
      subtitle="Cloud-optimized GeoTIFF & raster map tile generation"
      iconColor="#00a3e0"
      badge={{
        text: rendersCount > 0 ? "Active Ingress" : "Online (Idle)",
        variant: rendersCount > 0 ? "success" : "info"
      }}
      summaryCount={rendersCount.toLocaleString()}
      summaryLabel="renders"
      hasRangeToggle
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      metrics={[
        {
          id: "renders",
          label: "Tile Renders",
          value: rendersCount.toLocaleString(),
          color: "#00a3e0"
        },
        {
          id: "rate",
          label: "Avg Rate",
          value: `${(timeRange === "30d" ? titiler30dTotal / 43200 : titilerOverview.avgReqPerMin).toFixed(2)}/min`,
          color: "#0284c7"
        },
        {
          id: "layers",
          label: "Active Layers",
          value: titilerOverview.activeLayers,
          color: "#6366f1"
        }
      ]}
      activeMetric={activeMetric}
      onSelectMetric={(m) => setActiveMetric(m as any)}
      borderClassName="border-cyan-100"
      bottomContent={
        <div className="bg-white p-3.5 rounded-lg border border-gray-200 shadow-2xs space-y-2 pt-1">
          <div className="flex justify-between items-center border-b border-gray-100 pb-1.5">
            <div className="flex items-center space-x-2">
              <h4 className="text-xs font-semibold text-gray-800 uppercase tracking-wider">
                Top Rendered Layers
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
              {activeTitilerLayers.length} layers
            </span>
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
                        <td
                          className="py-1 pr-2 font-mono text-gray-800 truncate max-w-[130px]"
                          title={l.layer}
                        >
                          {l.layer}
                        </td>
                        <td className="py-1 pl-2 text-right">
                          <div className="flex items-center justify-end space-x-2">
                            <div className="w-16 bg-gray-100 rounded-full h-1.5 overflow-hidden hidden sm:block">
                              <div
                                className="bg-cyan-500 h-1.5 rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="font-bold text-gray-700 min-w-[28px]">
                              {l.count.toLocaleString()}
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
                No raster layers rendered in this period
              </p>
            )}
          </div>
        </div>
      }
    >
      <div className="h-48 w-full pt-1">
        {activeMetric === "renders" && (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={
                timeRange === "24h"
                  ? titilerTimeseries
                  : dailyHistory.map((d) => ({
                      time: d.label,
                      renders: d.titiler?.renders || 0
                    }))
              }
              margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={30} />
              <Tooltip />
              <Bar
                dataKey="renders"
                name="Tile Renders"
                fill="#00a3e0"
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
                  ? titilerTimeseries.map((d) => ({
                      time: d.time,
                      rate: Number((d.renders / 60).toFixed(2))
                    }))
                  : dailyHistory.map((d) => ({
                      time: d.label,
                      rate: Number(
                        ((d.titiler?.renders || 0) / 1440).toFixed(2)
                      )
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
                name="Avg Rate (renders/min)"
                fill="#0284c7"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
        {activeMetric === "layers" && (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={activeTitilerLayers
                .slice(0, 10)
                .map((l) => ({ name: l.layer, renders: l.count }))}
              margin={{ top: 5, right: 10, left: -10, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={30} />
              <Tooltip />
              <Bar
                dataKey="renders"
                name="Layer Renders"
                fill="#6366f1"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </MetricChartCard>
  );
};

export default TitilerCard;
