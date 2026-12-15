import React from "react";
import { ChartPieIcon } from "@heroicons/react/24/outline";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";

export interface TrafficShareCardProps {
  chartData: Array<{ name: string; value: number }>;
  totalRequests: number;
  appColors: Record<string, string>;
}

export const TrafficShareCard: React.FC<TrafficShareCardProps> = ({
  chartData,
  totalRequests,
  appColors
}) => {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-xs">
      <div className="flex items-center space-x-2 border-b border-gray-100 pb-3 mb-4">
        <div className="p-1.5 bg-[#004170] rounded-md text-white">
          <ChartPieIcon className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-sm font-bold text-gray-900">
            Traffic Share by Application Type
          </h2>
          <p className="text-xs text-gray-500">
            Distribution of requests across deployed workspace microservices
          </p>
        </div>
      </div>

      <div className="flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="h-48 w-full md:w-1/2">
          {chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={70}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {chartData.map((entry, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={appColors[entry.name] || appColors.default}
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(val: any) => [
                    `${Number(val).toLocaleString()} requests (${((Number(val) / (totalRequests || 1)) * 100).toFixed(1)}%)`,
                    "Share"
                  ]}
                />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-full text-xs text-gray-400">
              No traffic recorded in this range
            </div>
          )}
        </div>

        <div className="w-full md:w-1/2 space-y-2">
          {chartData.map((d) => {
            const pct =
              totalRequests > 0
                ? ((d.value / totalRequests) * 100).toFixed(1)
                : "0";
            return (
              <div
                key={d.name}
                className="flex items-center justify-between text-xs"
              >
                <div className="flex items-center space-x-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{
                      backgroundColor: appColors[d.name] || appColors.default
                    }}
                  />
                  <span className="font-mono text-gray-700">{d.name}</span>
                </div>
                <div className="font-mono font-medium text-gray-900">
                  {d.value.toLocaleString()}{" "}
                  <span className="text-gray-400 font-sans text-[10px]">
                    ({pct}%)
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default TrafficShareCard;
