import React from "react";
import Modal from "../../../components/Modal";
import { OperationMetricItem } from "../../../utils/api";
import { simplifyPodName } from "../../../utils/formatters";

export interface CrashDiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: OperationMetricItem[];
  failingPods: OperationMetricItem[];
  crashLoopingPods: OperationMetricItem[];
  totalRestarts: number;
}

export const CrashDiagnosticsModal: React.FC<CrashDiagnosticsModalProps> = ({
  isOpen,
  onClose,
  items,
  failingPods,
  crashLoopingPods,
  totalRestarts
}) => {
  if (!isOpen) return null;

  return (
    <Modal title="Crash Sentinel & Incident Diagnostics" onHide={onClose}>
      <div className="p-4 max-h-[75vh] overflow-y-auto space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-md">
            <p className="text-xs text-rose-700 font-semibold uppercase">
              Active Failures
            </p>
            <p className="text-xl font-bold text-rose-900 mt-1">
              {failingPods.length} Workloads
            </p>
          </div>
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-md">
            <p className="text-xs text-amber-700 font-semibold uppercase">
              CrashLoopBackOff
            </p>
            <p className="text-xl font-bold text-amber-900 mt-1">
              {crashLoopingPods.length} Workloads
            </p>
          </div>
          <div className="p-3 bg-gray-50 border border-gray-200 rounded-md">
            <p className="text-xs text-gray-600 font-semibold uppercase">
              Total Lifetime Restarts
            </p>
            <p className="text-xl font-bold text-gray-900 mt-1">
              {totalRestarts} Restarts
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50 text-gray-600 font-semibold text-xs uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 text-left">Workload / Container</th>
                <th className="px-4 py-3 text-left">Crash Status</th>
                <th className="px-4 py-3 text-left">Restarts</th>
                <th className="px-4 py-3 text-left">
                  Last Incident / Termination
                </th>
                <th className="px-4 py-3 text-left">Log Error Volume</th>
                <th className="px-4 py-3 text-left">Diagnostic &amp; Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {items.map((item, idx) => {
                const isCrash = item.is_crashloop;
                const isFailing = item.is_failing;
                const isRecentRestart =
                  item.restart_count > 0 &&
                  (!item.last_restart_time ||
                    Date.now() - new Date(item.last_restart_time).getTime() <
                      24 * 3600 * 1000);

                return (
                  <tr
                    key={`crash-${item.pod}-${item.container}-${idx}`}
                    className="hover:bg-gray-50 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div
                        className="font-medium text-gray-900 truncate max-w-[200px]"
                        title={item.pod}
                      >
                        {simplifyPodName(item.pod)}
                      </div>
                      <div className="text-xs text-gray-400 font-mono">
                        {item.container}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {isCrash ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 animate-pulse whitespace-nowrap">
                          CrashLoopBackOff
                        </span>
                      ) : isFailing ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 whitespace-nowrap">
                          Failing / Degraded
                        </span>
                      ) : isRecentRestart ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 whitespace-nowrap">
                          Recovered
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 whitespace-nowrap">
                          Stable
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      <span
                        className={
                          item.restart_count > 0
                            ? "font-bold text-amber-600"
                            : "text-gray-500"
                        }
                      >
                        {item.restart_count}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 font-mono">
                      {item.last_restart_time
                        ? (() => {
                            const d = new Date(item.last_restart_time);
                            return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
                          })()
                        : "No recent crashes"}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      {item.error_count > 0 ? (
                        <span className="font-bold text-rose-600">
                          {item.error_count.toLocaleString()} errors
                        </span>
                      ) : (
                        <span className="text-gray-400">0 errors</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {isCrash ? (
                        <span className="text-rose-700 font-medium">
                          Inspect pod crash logs &amp; restart policy
                        </span>
                      ) : isFailing ? (
                        <span className="text-rose-700 font-medium">
                          Verify container startup probes &amp; config
                        </span>
                      ) : item.restart_count > 5 ? (
                        <span className="text-amber-700 font-medium">
                          Frequent restarts: check memory limits (OOM)
                        </span>
                      ) : (
                        <span className="text-emerald-700">
                          Operating normally within SLO
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
};

export default CrashDiagnosticsModal;
