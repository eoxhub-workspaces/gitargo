import React, { useState } from "react";
import { GlobeAltIcon } from "@heroicons/react/24/outline";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from "recharts";
import MetricChartCard from "../../components/MetricChartCard";
import { formatBytes, simplifyPodName } from "../../utils/formatters";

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

export interface EgressCardProps {
  timeRange: "24h" | "30d";
  onTimeRangeChange: (r: "24h" | "30d") => void;
  egressPoints: any[];
  activeEgressWorkloads: string[];
  hasAnyRecordedEgress: boolean;
  totalRecordedEgress: number;
}

export const EgressCard: React.FC<EgressCardProps> = ({
  timeRange,
  onTimeRangeChange,
  egressPoints,
  activeEgressWorkloads,
  hasAnyRecordedEgress,
  totalRecordedEgress
}) => {
  const [activeMetric, setActiveMetric] = useState<"egress" | "rate">("egress");

  const egressMetrics = [
    {
      id: "egress",
      label: "Total Volume",
      value: formatBytes(totalRecordedEgress),
      sublabel: timeRange === "30d" ? "30d outbound" : "24h outbound"
    },
    {
      id: "rate",
      label: "Transfer Rate",
      value: `${(totalRecordedEgress / (timeRange === "30d" ? 2592000 : 86400) / 1024).toFixed(1)} KB/s`,
      sublabel: "outbound bandwidth"
    }
  ];

  return (
    <MetricChartCard
      title="External Network Egress & Outbound Traffic"
      subtitle="Volume of outbound bytes transferred to external internet destinations"
      badge={
        hasAnyRecordedEgress
          ? { text: "Egress Active", variant: "info" }
          : { text: "Nominal Egress", variant: "neutral" }
      }
      iconColor="#10b981"
      icon={<GlobeAltIcon className="h-5 w-5" />}
      hasRangeToggle
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      metrics={egressMetrics}
      activeMetric={activeMetric}
      onSelectMetric={(id) => setActiveMetric(id as "egress" | "rate")}
      bottomContent={
        activeEgressWorkloads.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mr-1">
              Active Workloads:
            </span>
            {activeEgressWorkloads.slice(0, 8).map((w, idx) => (
              <span
                key={w}
                className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-emerald-50 text-emerald-800 border border-emerald-200"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: POD_COLORS[idx % POD_COLORS.length]
                  }}
                />
                <span className="truncate max-w-[140px]" title={w}>
                  {simplifyPodName(w)}
                </span>
              </span>
            ))}
          </div>
        )
      }
    >
      <div className="h-60 w-full">
        {!hasAnyRecordedEgress ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-4">
            <span className="text-sm font-medium text-gray-500">
              Zero outbound network egress bytes measured across the{" "}
              {timeRange === "30d" ? "past 30 days" : "last 24 hours"}
            </span>
            <span className="text-xs text-gray-400 mt-1">
              Workloads are isolated or communicating purely within cluster
              networks
            </span>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={egressPoints}
              margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} />
              <YAxis
                tickFormatter={(v) => formatBytes(Number(v))}
                tick={{ fontSize: 10 }}
              />
              <Tooltip formatter={(value: any) => formatBytes(Number(value))} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {activeEgressWorkloads.map((w, index) => (
                <Area
                  key={w}
                  type="monotone"
                  dataKey={w}
                  name={simplifyPodName(w)}
                  stackId="1"
                  stroke={POD_COLORS[index % POD_COLORS.length]}
                  fill={POD_COLORS[index % POD_COLORS.length]}
                  fillOpacity={0.6}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </MetricChartCard>
  );
};

export default EgressCard;
