import React from "react";
import {
  ServerIcon,
  ShieldExclamationIcon,
  LockClosedIcon,
  CpuChipIcon,
  ChevronRightIcon,
  ShieldCheckIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon
} from "@heroicons/react/24/outline";
import { formatBytes } from "../../utils/formatters";

export interface SystemReliabilityCardsProps {
  isCritical: boolean;
  isWarning: boolean;
  failingPodsCount: number;
  crashLoopingPodsCount: number;
  expiringCertsCount: number;
  runningPods: number;
  totalPods: number;
  totalRestarts: number;
  certificatesCount: number;
  hasSpikes: boolean;
  cpuUsageCores: number;
  memoryUsageBytes: number;
  onOpenModal: (modal: "pods" | "crashes" | "certs" | "resources") => void;
}

export const SystemReliabilityCards: React.FC<SystemReliabilityCardsProps> = ({
  isCritical,
  isWarning,
  failingPodsCount,
  crashLoopingPodsCount,
  expiringCertsCount,
  runningPods,
  totalPods,
  totalRestarts,
  certificatesCount,
  hasSpikes,
  cpuUsageCores,
  memoryUsageBytes,
  onOpenModal
}) => {
  return (
    <div className="space-y-4">
      {/* Workspace Health Alert Banner */}
      <div
        className={`p-4 rounded-lg border flex items-center justify-between transition-colors ${
          isCritical
            ? "bg-rose-50 border-rose-200 text-rose-900"
            : isWarning
              ? "bg-amber-50 border-amber-200 text-amber-900"
              : "bg-emerald-50 border-emerald-200 text-emerald-900"
        }`}
      >
        <div className="flex items-center space-x-3">
          {isCritical ? (
            <ExclamationCircleIcon className="h-6 w-6 text-rose-600 flex-shrink-0 animate-pulse" />
          ) : isWarning ? (
            <ExclamationTriangleIcon className="h-6 w-6 text-amber-600 flex-shrink-0" />
          ) : (
            <ShieldCheckIcon className="h-6 w-6 text-emerald-600 flex-shrink-0" />
          )}
          <div>
            <h2 className="text-sm font-bold">
              {isCritical
                ? "Incident Alert: Workload Failures Detected"
                : isWarning
                  ? "Operational Advisory: Warning Thresholds Reached"
                  : "All Systems Nominal"}
            </h2>
            <p className="text-xs opacity-90 mt-0.5">
              {isCritical
                ? `${failingPodsCount} workloads degraded or crashing. Immediate attention required.`
                : isWarning
                  ? "Minor anomalies detected (expiring certificates, resource spikes, or CVEs)."
                  : "Zero degraded workloads, certificates valid, resource consumption within baseline limits."}
            </p>
          </div>
        </div>
        <div className="text-right hidden sm:block">
          <span
            className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded ${
              isCritical
                ? "bg-rose-200/80 text-rose-900"
                : isWarning
                  ? "bg-amber-200/80 text-amber-900"
                  : "bg-emerald-200/80 text-emerald-900"
            }`}
          >
            {isCritical ? "Critical" : isWarning ? "Warning" : "Healthy"}
          </span>
        </div>
      </div>

      {/* 4 Interactive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Pod Health */}
        <div
          onClick={() => onOpenModal("pods")}
          className="bg-white p-5 rounded-lg border border-gray-200 shadow-xs hover:shadow-md transition-shadow cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Workload Health
              </p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">
                {runningPods} / {totalPods}
              </h3>
              <p className="text-xs text-gray-500 mt-1">
                {failingPodsCount === 0
                  ? "0 active failures"
                  : `${failingPodsCount} actively failing`}
              </p>
            </div>
            <div
              className={`p-3 rounded-lg ${failingPodsCount > 0 ? "bg-rose-50 text-rose-600" : "bg-blue-50 text-[#004170]"}`}
            >
              <ServerIcon className="h-6 w-6" />
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-gray-100 flex items-center justify-between text-xs text-blue-600 group-hover:underline">
            <span>Inspect pods status</span>
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </div>
        </div>

        {/* Card 2: Crash Sentinel */}
        <div
          onClick={() => onOpenModal("crashes")}
          className="bg-white p-5 rounded-lg border border-gray-200 shadow-xs hover:shadow-md transition-shadow cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Crash Sentinel
              </p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">
                {crashLoopingPodsCount > 0
                  ? `${crashLoopingPodsCount} Crashing`
                  : "Normal"}
              </h3>
              <p className="text-xs text-gray-500 mt-1">
                {totalRestarts} lifetime restarts
              </p>
            </div>
            <div
              className={`p-3 rounded-lg ${crashLoopingPodsCount > 0 ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-600"}`}
            >
              <ShieldExclamationIcon className="h-6 w-6" />
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-gray-100 flex items-center justify-between text-xs text-blue-600 group-hover:underline">
            <span>View crash diagnostics &amp; restarts</span>
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </div>
        </div>

        {/* Card 3: TLS Certificates */}
        <div
          onClick={() => onOpenModal("certs")}
          className="bg-white p-5 rounded-lg border border-gray-200 shadow-xs hover:shadow-md transition-shadow cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                TLS Certificates
              </p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">
                {certificatesCount} Monitored
              </h3>
              <p className="text-xs text-gray-500 mt-1">
                {expiringCertsCount > 0
                  ? `${expiringCertsCount} expiring soon`
                  : "All certificates valid"}
              </p>
            </div>
            <div
              className={`p-3 rounded-lg ${expiringCertsCount > 0 ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600"}`}
            >
              <LockClosedIcon className="h-6 w-6" />
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-gray-100 flex items-center justify-between text-xs text-blue-600 group-hover:underline">
            <span>View certificates</span>
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </div>
        </div>

        {/* Card 4: Resource Baseline */}
        <div
          onClick={() => onOpenModal("resources")}
          className="bg-white p-5 rounded-lg border border-gray-200 shadow-xs hover:shadow-md transition-shadow cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Resource Sentinel
              </p>
              <h3 className="text-2xl font-bold text-gray-900 mt-1">
                {hasSpikes ? "Spike Detected" : "Stable Baseline"}
              </h3>
              <p className="text-xs text-gray-500 mt-1">
                {cpuUsageCores.toFixed(2)} cores |{" "}
                {formatBytes(memoryUsageBytes)}
              </p>
            </div>
            <div
              className={`p-3 rounded-lg ${hasSpikes ? "bg-amber-50 text-amber-600" : "bg-purple-50 text-purple-600"}`}
            >
              <CpuChipIcon className="h-6 w-6" />
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-gray-100 flex items-center justify-between text-xs text-blue-600 group-hover:underline">
            <span>View resource baseline</span>
            <ChevronRightIcon className="h-3.5 w-3.5" />
          </div>
        </div>
      </div>
    </div>
  );
};

export default SystemReliabilityCards;
