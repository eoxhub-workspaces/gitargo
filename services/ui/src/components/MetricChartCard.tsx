import React, { useState } from "react";
import { ChevronDownIcon, ChevronUpIcon } from "@heroicons/react/24/outline";

export interface MetricOption {
  id: string;
  label: string;
  value: string | number;
  sublabel?: string;
  color?: string;
}

export interface MetricChartCardProps {
  title: string;
  subtitle?: string;
  badge?: {
    text: string;
    variant?: "success" | "warning" | "info" | "neutral" | "danger";
  };
  iconColor?: string;
  icon?: React.ReactNode;
  summaryCount?: string | number;
  summaryLabel?: string;
  initialCollapsed?: boolean;
  isCollapsed?: boolean;
  onCollapseChange?: (collapsed: boolean) => void;

  // Metric selection (clickable chips to change chart dataset)
  metrics?: MetricOption[];
  activeMetric?: string;
  onSelectMetric?: (metricId: string) => void;

  // Time range toggle (24h vs 30d)
  hasRangeToggle?: boolean;
  timeRange?: "24h" | "30d";
  onTimeRangeChange?: (range: "24h" | "30d") => void;
  rangeLabels?: { "24h": string; "30d": string };

  // Main chart or content
  children?: React.ReactNode;

  // Optional bottom section (tables, lists, breakdowns)
  bottomContent?: React.ReactNode;

  className?: string;
  borderClassName?: string;
}

const BADGE_VARIANTS = {
  success: "bg-emerald-100 text-emerald-800 border-emerald-200",
  warning: "bg-amber-100 text-amber-800 border-amber-200",
  danger: "bg-red-100 text-red-800 border-red-200",
  info: "bg-blue-100 text-blue-800 border-blue-200",
  neutral: "bg-gray-100 text-gray-600 border-gray-200"
};

export const MetricChartCard: React.FC<MetricChartCardProps> = ({
  title,
  subtitle,
  badge,
  iconColor = "#004170",
  icon,
  summaryCount,
  summaryLabel,
  initialCollapsed = false,
  isCollapsed: controlledCollapsed,
  onCollapseChange,
  metrics,
  activeMetric,
  onSelectMetric,
  hasRangeToggle = true,
  timeRange = "24h",
  onTimeRangeChange,
  rangeLabels = { "24h": "24h", "30d": "30d" },
  children,
  bottomContent,
  className = "",
  borderClassName = "border-gray-200"
}) => {
  const [internalCollapsed, setInternalCollapsed] = useState(initialCollapsed);
  const isCollapsed =
    controlledCollapsed !== undefined ? controlledCollapsed : internalCollapsed;

  const toggleCollapse = () => {
    const next = !isCollapsed;
    if (controlledCollapsed === undefined) {
      setInternalCollapsed(next);
    }
    if (onCollapseChange) {
      onCollapseChange(next);
    }
  };

  return (
    <div
      className={`bg-white rounded-xl border shadow-2xs transition-all ${borderClassName} ${className}`}
    >
      {/* Card Header */}
      <div className="flex items-center justify-between p-4">
        <div className="flex items-center space-x-2.5 min-w-0">
          {icon ? (
            <div
              className="p-1.5 rounded-lg text-white"
              style={{ backgroundColor: iconColor }}
            >
              {icon}
            </div>
          ) : (
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: iconColor }}
            />
          )}
          <div className="min-w-0">
            <div className="flex items-center space-x-2 flex-wrap gap-y-1">
              <h3 className="text-sm font-bold text-gray-900 truncate">
                {title}
              </h3>
              {badge && (
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                    BADGE_VARIANTS[badge.variant || "neutral"]
                  }`}
                >
                  {badge.text}
                </span>
              )}
            </div>
            {subtitle && (
              <p className="text-xs text-gray-500 truncate mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center space-x-2 shrink-0 ml-2">
          {summaryCount !== undefined && (
            <div className="hidden sm:block text-right mr-2">
              <span className="text-sm font-bold text-gray-900">
                {summaryCount}
              </span>
              {summaryLabel && (
                <span className="text-xs text-gray-400 ml-1">
                  {summaryLabel}
                </span>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={toggleCollapse}
            className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded transition-colors focus:outline-none"
            title={isCollapsed ? `Expand ${title}` : `Collapse ${title}`}
            aria-expanded={!isCollapsed}
          >
            {isCollapsed ? (
              <ChevronDownIcon className="h-4 w-4" />
            ) : (
              <ChevronUpIcon className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Body */}
      {!isCollapsed && (
        <div className="px-4 pb-4 space-y-3.5 border-t border-gray-100 pt-3">
          {/* Top Control Bar: Metric Selector Chips + Time Range Toggle */}
          {(metrics || hasRangeToggle) && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 bg-gray-50/90 p-2 rounded-lg border border-gray-200">
              {/* Metric Selector Chips */}
              {metrics && metrics.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {metrics.map((m) => {
                    const isActive = activeMetric === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onSelectMetric && onSelectMetric(m.id)}
                        className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded transition-all cursor-pointer font-medium ${
                          isActive
                            ? "bg-white text-gray-900 shadow-xs border border-gray-300 ring-2 ring-blue-500/20 font-semibold"
                            : "bg-transparent text-gray-600 hover:bg-white hover:text-gray-900 hover:shadow-2xs border border-transparent"
                        }`}
                        title={`Display ${m.label} on chart`}
                      >
                        <span
                          className={
                            isActive
                              ? "text-gray-700 font-semibold"
                              : "text-gray-500"
                          }
                        >
                          {m.label}:
                        </span>
                        <span
                          className="font-bold"
                          style={{
                            color: isActive ? m.color || iconColor : undefined
                          }}
                        >
                          {m.value}
                        </span>
                        {m.sublabel && (
                          <span className="text-[10px] text-gray-400">
                            ({m.sublabel})
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Isolated 24h / 30d Toggle */}
              {hasRangeToggle && onTimeRangeChange && (
                <div className="inline-flex rounded-md shadow-2xs border border-gray-300 bg-white p-0.5 ml-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => onTimeRangeChange("24h")}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                      timeRange === "24h"
                        ? "bg-[#004170] text-white shadow-2xs font-semibold"
                        : "text-gray-600 hover:text-gray-900"
                    }`}
                  >
                    {rangeLabels["24h"]}
                  </button>
                  <button
                    type="button"
                    onClick={() => onTimeRangeChange("30d")}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                      timeRange === "30d"
                        ? "bg-[#004170] text-white shadow-2xs font-semibold"
                        : "text-gray-600 hover:text-gray-900"
                    }`}
                  >
                    {rangeLabels["30d"]}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Main Chart Area */}
          {children && <div className="w-full">{children}</div>}

          {/* Bottom Content Area (Tables, Breakdowns, Lists) */}
          {bottomContent && <div className="w-full pt-1">{bottomContent}</div>}
        </div>
      )}
    </div>
  );
};

export default MetricChartCard;
