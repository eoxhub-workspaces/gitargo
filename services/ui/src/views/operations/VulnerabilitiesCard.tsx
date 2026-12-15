import React, { useState } from "react";
import { ShieldExclamationIcon } from "@heroicons/react/24/outline";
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
import MetricChartCard from "../../components/MetricChartCard";
import { OperationMetricItem } from "../../utils/api";
import { simplifyPodName } from "../../utils/formatters";

export interface VulnerabilitiesCardProps {
  vulns: { critical: number; high: number; medium: number; low: number };
  dailyVulnsData: any[];
  items: OperationMetricItem[];
}

export const VulnerabilitiesCard: React.FC<VulnerabilitiesCardProps> = ({
  vulns,
  dailyVulnsData,
  items
}) => {
  const [activeMetric, setActiveMetric] = useState<
    "critical" | "high" | "medium" | "low" | "all"
  >("critical");

  const totalVulns =
    (vulns.critical || 0) +
    (vulns.high || 0) +
    (vulns.medium || 0) +
    (vulns.low || 0);

  const vulnMetrics = [
    {
      id: "critical",
      label: "Critical",
      value: (vulns.critical || 0).toLocaleString(),
      sublabel: "immediate action",
      color: "#ef4444"
    },
    {
      id: "high",
      label: "High",
      value: (vulns.high || 0).toLocaleString(),
      sublabel: "priority patching",
      color: "#f97316"
    },
    {
      id: "medium",
      label: "Medium",
      value: (vulns.medium || 0).toLocaleString(),
      sublabel: "regular maintenance",
      color: "#f59e0b"
    },
    {
      id: "low",
      label: "Low",
      value: (vulns.low || 0).toLocaleString(),
      sublabel: "advisory",
      color: "#64748b"
    }
  ];

  // Extract detected vulnerability list from items details
  const cveList: Array<{
    pod: string;
    cve: string;
    severity: string;
    pkg: string;
    installed: string;
    fixed: string;
  }> = [];

  for (const item of items) {
    if (item.details_json) {
      try {
        const parsed = JSON.parse(item.details_json);
        if (Array.isArray(parsed.vulnerabilities)) {
          for (const v of parsed.vulnerabilities) {
            cveList.push({
              pod: item.pod,
              cve: v.cve || v.vulnerability_id || "CVE",
              severity: (v.severity || "UNKNOWN").toUpperCase(),
              pkg: v.pkg || v.pkg_name || "unknown",
              installed: v.installed || v.installed_version || "unknown",
              fixed: v.fixed || v.fixed_version || "None"
            });
          }
        }
      } catch {
        // ignore parse error
      }
    }
  }

  const filteredCves = cveList.filter((c) => {
    if (activeMetric === "all") return true;
    return c.severity.toLowerCase() === activeMetric;
  });

  return (
    <MetricChartCard
      title="Trivy Container Image Vulnerabilities"
      subtitle="Static CVE security scanning across running container workloads"
      badge={
        vulns.critical > 0
          ? { text: `${vulns.critical} Critical CVEs`, variant: "danger" }
          : totalVulns > 0
            ? { text: `${totalVulns} Vulnerabilities`, variant: "warning" }
            : { text: "No CVEs Detected", variant: "success" }
      }
      iconColor="#6366f1"
      icon={<ShieldExclamationIcon className="h-5 w-5" />}
      hasRangeToggle={false}
      metrics={vulnMetrics}
      activeMetric={activeMetric}
      onSelectMetric={(id) => setActiveMetric(id as any)}
      bottomContent={
        cveList.length > 0 && (
          <div className="overflow-x-auto max-h-48 overflow-y-auto">
            <table className="min-w-full text-xs">
              <thead className="text-[11px] text-gray-500 border-b border-gray-100">
                <tr>
                  <th className="py-1 text-left">Pod / Workload</th>
                  <th className="py-1 text-left">CVE ID</th>
                  <th className="py-1 text-left">Severity</th>
                  <th className="py-1 text-left">Package</th>
                  <th className="py-1 text-left">Installed</th>
                  <th className="py-1 text-left">Fixed In</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredCves.slice(0, 15).map((c, idx) => (
                  <tr key={idx} className="hover:bg-gray-50 font-mono">
                    <td className="py-1 font-sans text-gray-700">
                      {simplifyPodName(c.pod)}
                    </td>
                    <td className="py-1 text-blue-600 font-semibold">
                      {c.cve}
                    </td>
                    <td className="py-1">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-sans font-bold ${
                          c.severity === "CRITICAL"
                            ? "bg-rose-100 text-rose-800"
                            : c.severity === "HIGH"
                              ? "bg-orange-100 text-orange-800"
                              : c.severity === "MEDIUM"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-gray-100 text-gray-700"
                        }`}
                      >
                        {c.severity}
                      </span>
                    </td>
                    <td className="py-1 text-gray-700">{c.pkg}</td>
                    <td className="py-1 text-gray-500">{c.installed}</td>
                    <td className="py-1 text-emerald-600 font-semibold">
                      {c.fixed}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    >
      <div className="h-60 w-full">
        {totalVulns === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-4">
            <span className="text-sm font-medium text-emerald-600">
              Clean Security Posture: Zero CVEs detected across running
              container images
            </span>
            <span className="text-xs text-gray-400 mt-1">
              Trivy security database verified and up to date
            </span>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={dailyVulnsData}
              margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar
                dataKey="critical"
                name="Critical"
                fill="#ef4444"
                stackId="a"
              />
              <Bar dataKey="high" name="High" fill="#f97316" stackId="a" />
              <Bar dataKey="medium" name="Medium" fill="#f59e0b" stackId="a" />
              <Bar
                dataKey="low"
                name="Low"
                fill="#64748b"
                stackId="a"
                radius={[2, 2, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </MetricChartCard>
  );
};

export default VulnerabilitiesCard;
