import React, { useState } from "react";
import Modal from "../Modal";
import Spinner from "../global/Spinner";
import toast from "react-hot-toast";
import {
  DocumentTextIcon,
  ArrowDownTrayIcon,
  ClipboardDocumentIcon,
  ClipboardDocumentCheckIcon
} from "@heroicons/react/24/outline";
import {
  OperationsReportResponse,
  AnalyticsReportResponse
} from "../../utils/api";

export interface QuarterlyReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  type: "analytics" | "operations";
  selectedQuarter: string;
  onQuarterChange: (quarter: string) => void;
  onGenerate: (quarter: string) => void;
  loading: boolean;
  reportData: OperationsReportResponse | AnalyticsReportResponse | null;
}

export const QuarterlyReportModal: React.FC<QuarterlyReportModalProps> = ({
  isOpen,
  onClose,
  title,
  type,
  selectedQuarter,
  onQuarterChange,
  onGenerate,
  loading,
  reportData
}) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleCopyToClipboard = async () => {
    if (!reportData?.markdown) return;
    try {
      const htmlContent = reportData?.html || reportData.markdown;
      const blobHtml = new Blob([htmlContent], { type: "text/html" });
      const blobText = new Blob([reportData.markdown], { type: "text/plain" });
      const clipboardItem = new ClipboardItem({
        "text/html": blobHtml,
        "text/plain": blobText
      });
      await navigator.clipboard.write([clipboardItem]);
      setCopied(true);
      toast.success("Report copied to clipboard!");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      await navigator.clipboard.writeText(reportData.markdown);
      setCopied(true);
      toast.success("Report markdown copied to clipboard!");
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const filePrefix =
    type === "analytics"
      ? "workspace-analytics-report"
      : "workspace-operations-report";
  const slug = selectedQuarter.toLowerCase().replace(/\s+/g, "-");

  const handleDownloadMarkdown = () => {
    if (!reportData?.markdown) return;
    const blob = new Blob([reportData.markdown], {
      type: "text/markdown;charset=utf-8"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filePrefix}-${slug}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadHtml = () => {
    if (!reportData) return;
    const htmlContent =
      reportData.html ||
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:sans-serif;padding:2rem;line-height:1.6;color:#1e293b;}</style></head><body><pre>${reportData.markdown}</pre></body></html>`;
    const blob = new Blob([htmlContent], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filePrefix}-${slug}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isOpsReport = (
    r: OperationsReportResponse | AnalyticsReportResponse
  ): r is OperationsReportResponse => "healthStatus" in r.metadata;

  return (
    <Modal title={title} onHide={onClose}>
      <div className="p-5 max-h-[80vh] flex flex-col space-y-4">
        {/* Top Toolbar */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-gray-200">
          <div className="flex items-center space-x-2 flex-wrap gap-2">
            <label
              htmlFor="quarter-select"
              className="text-xs font-semibold text-gray-600 uppercase"
            >
              Report Period:
            </label>
            <select
              id="quarter-select"
              value={selectedQuarter}
              onChange={(e) => {
                onQuarterChange(e.target.value);
                onGenerate(e.target.value);
              }}
              className="text-xs border border-gray-300 rounded-md px-2.5 py-1.5 bg-white text-gray-800 shadow-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="Q4 2026">Q4 2026 (Oct – Dec)</option>
              <option value="Q3 2026">Q3 2026 (Jul – Sep)</option>
              <option value="Q2 2026">Q2 2026 (Apr – Jun)</option>
              <option value="Q1 2026">Q1 2026 (Jan – Mar)</option>
            </select>

            <button
              type="button"
              onClick={() => onGenerate(selectedQuarter)}
              disabled={loading}
              className="inline-flex items-center px-3 py-1.5 border border-transparent text-xs font-semibold rounded-md shadow-sm text-white bg-[#004170] hover:bg-[#003155] focus:outline-none transition-colors disabled:opacity-50"
            >
              {loading ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin mr-1.5" />
                  Generating...
                </>
              ) : (
                <>
                  <DocumentTextIcon className="h-4 w-4 mr-1.5 text-white" />
                  Generate Report
                </>
              )}
            </button>

            {reportData?.metadata && (
              <>
                {isOpsReport(reportData) ? (
                  <span
                    className={`text-xs px-2 py-0.5 rounded font-semibold ${
                      reportData.metadata.healthStatus === "Nominal"
                        ? "bg-emerald-100 text-emerald-800"
                        : reportData.metadata.healthStatus === "Warning"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {reportData.metadata.healthStatus} (
                    {reportData.metadata.availabilityPercent}% SLA)
                  </span>
                ) : (
                  <span className="text-xs px-2 py-0.5 rounded font-semibold bg-blue-100 text-blue-800">
                    {reportData.metadata.totalRequests?.toLocaleString()}{" "}
                    requests evaluated
                  </span>
                )}
              </>
            )}
          </div>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={handleCopyToClipboard}
              disabled={loading || !reportData?.markdown}
              className="inline-flex items-center px-3 py-1.5 border border-gray-300 shadow-sm text-xs font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none transition-colors disabled:opacity-50"
              title="Copy formatted Markdown to clipboard ready to paste into Word or Docs"
            >
              {copied ? (
                <>
                  <ClipboardDocumentCheckIcon className="h-4 w-4 mr-1 text-emerald-600" />
                  <span className="text-emerald-700 font-semibold">
                    Copied!
                  </span>
                </>
              ) : (
                <>
                  <ClipboardDocumentIcon className="h-4 w-4 mr-1 text-blue-600" />
                  <span>Copy to Clipboard</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadMarkdown}
              disabled={loading || !reportData?.markdown}
              className="inline-flex items-center px-3 py-1.5 border border-transparent text-xs font-medium rounded-md shadow-sm text-white bg-emerald-600 hover:bg-emerald-700 focus:outline-none transition-colors disabled:opacity-50"
              title="Download Markdown report file"
            >
              <ArrowDownTrayIcon className="h-4 w-4 mr-1 text-white" />
              <span>Download .md</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadHtml}
              disabled={loading || (!reportData?.html && !reportData?.markdown)}
              className="inline-flex items-center px-3 py-1.5 border border-transparent text-xs font-medium rounded-md shadow-sm text-white bg-blue-600 hover:bg-blue-700 focus:outline-none transition-colors disabled:opacity-50"
              title="Download self-contained HTML report with embedded charts"
            >
              <ArrowDownTrayIcon className="h-4 w-4 mr-1 text-white" />
              <span>Download .html</span>
            </button>
          </div>
        </div>

        {/* Report Content Preview */}
        <div className="flex-1 overflow-y-auto bg-gray-50 border border-gray-200 rounded-md p-4 max-h-[55vh]">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 space-y-2">
              <Spinner />
              <p className="text-xs text-gray-500">
                Compiling {type} telemetry and generating report from cold
                storage...
              </p>
            </div>
          ) : reportData?.markdown ? (
            <pre className="text-xs font-mono text-gray-800 whitespace-pre-wrap leading-relaxed">
              {reportData.markdown}
            </pre>
          ) : (
            <div className="text-center py-16 space-y-3">
              <DocumentTextIcon className="h-10 w-10 text-gray-400 mx-auto" />
              <h4 className="text-sm font-semibold text-gray-700">
                On-Demand Quarterly{" "}
                {type === "analytics" ? "Analytics" : "Operations"} Report
              </h4>
              <p className="text-xs text-gray-500 max-w-sm mx-auto">
                Select a report period above and click{" "}
                <span className="font-semibold text-gray-700">
                  &quot;Generate Report&quot;
                </span>{" "}
                to extract cold Parquet metrics and generate the document.
              </p>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default QuarterlyReportModal;
