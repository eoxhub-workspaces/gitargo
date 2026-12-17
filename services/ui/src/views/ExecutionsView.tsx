import React, { useEffect, useState, useMemo, useRef } from "react";

declare const process: { env: Record<string, string | undefined> };
import { useLocation, useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  getExecutions,
  WorkflowExecution,
  WorkflowExecutionMetrics,
  getExecutionMetrics,
  getLogs,
  deleteExecution,
  terminateExecution
} from "../utils/api";
import Spinner from "../components/global/Spinner";
import { InfoButton } from "../components/global/InfoButton";
import {
  CheckCircleIcon,
  XCircleIcon,
  ClockIcon,
  ArrowPathIcon,
  CommandLineIcon,
  ChevronLeftIcon,
  TrashIcon,
  StopIcon,
  DocumentIcon,
  PhotoIcon,
  DocumentTextIcon,
  ArrowDownTrayIcon,
  ListBulletIcon,
  CpuChipIcon,
  InboxStackIcon
} from "@heroicons/react/24/outline";

const PHASE_BADGE_CLASSES: Record<string, string> = {
  Succeeded: "bg-green-100 text-green-800 border-green-200",
  Running: "bg-blue-100 text-blue-800 border-blue-200",
  Failed: "bg-red-100 text-red-800 border-red-200",
  Error: "bg-red-100 text-red-800 border-red-200",
  Pending: "bg-yellow-100 text-yellow-800 border-yellow-200",
  PodInitializing: "bg-yellow-100 text-yellow-800 border-yellow-200"
};

const getPhaseBadgeClass = (phase?: string): string => {
  return (
    PHASE_BADGE_CLASSES[phase || ""] ||
    "bg-gray-100 text-gray-800 border-gray-200"
  );
};

const getPhaseTextClass = (phase?: string): string => {
  switch (phase) {
    case "Succeeded":
      return "text-green-400";
    case "Running":
      return "text-blue-400 font-semibold animate-pulse";
    case "Pending":
    case "PodInitializing":
      return "text-yellow-400 font-semibold animate-pulse";
    default:
      return "text-red-400";
  }
};

// Helper function to simplify Argo status messages and determine type
const parseStatusMessage = (exe: any, specificMessage?: string) => {
  let rawMessage = specificMessage || exe?.status?.message;

  // If no workflow-level message, check if any nodes have a message (e.g. for pending workflows)
  if (!rawMessage && exe?.status?.nodes) {
    const nodesWithMsgs = Object.values(exe.status.nodes).filter(
      (n: any) => n.message
    ) as any[];
    if (nodesWithMsgs.length > 0) {
      // Prefer quota or forbidden messages, otherwise just take the first one
      const quotaNode = nodesWithMsgs.find(
        (n: any) =>
          n.message.toLowerCase().includes("quota") ||
          n.message.toLowerCase().includes("forbidden")
      );
      rawMessage = (quotaNode || nodesWithMsgs[0]).message;
    }
  }

  if (!rawMessage) return null;

  let cleanMessage = rawMessage;

  // Remove "error in entry template execution: "
  cleanMessage = cleanMessage.replace(
    /error in entry template execution:\s*/i,
    ""
  );

  // Remove pods "pod-name" is forbidden:
  cleanMessage = cleanMessage.replace(
    /pods?\s+"[^"]+"\s+is\s+forbidden:\s*/i,
    ""
  );

  // Sometimes pod name is without quotes
  cleanMessage = cleanMessage.replace(
    /pods?\s+[a-zA-Z0-9-]+\s+is\s+forbidden:\s*/i,
    ""
  );

  if (cleanMessage.length > 0) {
    cleanMessage = cleanMessage.charAt(0).toUpperCase() + cleanMessage.slice(1);
  }

  const isWarning =
    cleanMessage.toLowerCase().includes("exceeded quota") ||
    cleanMessage.toLowerCase().includes("pending") ||
    cleanMessage.toLowerCase().includes("initializing") ||
    cleanMessage.toLowerCase().includes("podinitializing");

  return {
    text: cleanMessage,
    type: isWarning ? "warning" : "error",
    original: rawMessage
  };
};

const ExecutionsView: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { name: paramName } = useParams<{ name?: string }>();
  const [executions, setExecutions] = useState<WorkflowExecution[]>([]);
  const [loading, setLoading] = useState(true);
  const isInitialLoadRef = useRef(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedExe, setSelectedExe] = useState<WorkflowExecution | null>(
    null
  );
  const [logs, setLogs] = useState<string>("");
  const [logsLoading, setLogsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [viewType, setViewType] = useState<"logs" | "details">("logs");
  const [selectedArtifact, setSelectedArtifact] = useState<{
    nodeId: string;
    name: string;
    workflowName: string;
    fileNameForDetection?: string;
    type?: string;
  } | null>(null);
  const [artifactContent, setArtifactContent] = useState<string | null>(null);
  const [artifactLoading, setArtifactLoading] = useState(false);
  const [executionMetrics, setExecutionMetrics] =
    useState<WorkflowExecutionMetrics | null>(null);
  const [stepMetrics, setStepMetrics] =
    useState<WorkflowExecutionMetrics | null>(null);

  const formatCpu = (cores: number) => {
    if (!cores || cores <= 0) return "< 1m";
    if (cores < 0.001) return "< 1m";
    if (cores < 1) return `${Math.round(cores * 1000)}m`;
    return `${cores.toFixed(2)} Cores`;
  };

  const formatMemory = (bytes: number) => {
    if (!bytes) return "0 Bytes";
    const gb = bytes / (1024 * 1024 * 1024);
    if (gb >= 1) return `${gb.toFixed(2)} GiB`;
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(0)} MiB`;
  };

  useEffect(() => {
    let timer: any = null;
    let retryTimer: any = null;

    if (selectedExe?.metadata.name) {
      const fetchMetrics = () => {
        getExecutionMetrics(selectedExe.metadata.name)
          .then((m) => {
            setExecutionMetrics(m);
            if ((!m || !m.available) && selectedExe.status?.phase) {
              retryTimer = setTimeout(() => {
                getExecutionMetrics(selectedExe.metadata.name)
                  .then((m2) => setExecutionMetrics(m2))
                  .catch(() => {});
              }, 3000);
            }
          })
          .catch(() => setExecutionMetrics(null));
      };

      fetchMetrics();

      if (selectedExe.status?.phase === "Running") {
        timer = setInterval(fetchMetrics, 10000);
      }
    } else {
      setExecutionMetrics(null);
    }

    return () => {
      if (timer) clearInterval(timer);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [
    selectedExe?.metadata.name,
    selectedExe?.status?.phase,
    selectedExe?.status?.finishedAt
  ]);

  useEffect(() => {
    let timer: any = null;
    let retryTimer: any = null;

    if (
      selectedExe?.metadata.name &&
      selectedNodeId &&
      selectedNodeId !== "workflow-overview"
    ) {
      const nodeObj = selectedExe.status?.nodes?.[selectedNodeId];
      const stepPod = nodeObj?.id || nodeObj?.name || selectedNodeId;

      const fetchStepMetrics = () => {
        getExecutionMetrics(selectedExe.metadata.name, stepPod)
          .then((m) => {
            setStepMetrics(m);
            if ((!m || !m.available) && selectedExe.status?.phase) {
              retryTimer = setTimeout(() => {
                getExecutionMetrics(selectedExe.metadata.name, stepPod)
                  .then((m2) => setStepMetrics(m2))
                  .catch(() => {});
              }, 3000);
            }
          })
          .catch(() => setStepMetrics(null));
      };

      fetchStepMetrics();

      if (selectedExe.status?.phase === "Running") {
        timer = setInterval(fetchStepMetrics, 10000);
      }
    } else {
      setStepMetrics(null);
    }

    return () => {
      if (timer) clearInterval(timer);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [
    selectedExe?.metadata.name,
    selectedNodeId,
    selectedExe?.status?.phase,
    selectedExe?.status?.finishedAt
  ]);

  const queryParams = useMemo(
    () => new URLSearchParams(location.search),
    [location.search]
  );
  const cronFilter = queryParams.get("cron");
  const workflowFilter = queryParams.get("workflow");
  const runFilter = queryParams.get("run");
  const targetRun = paramName || runFilter;

  const [uiWorkflowFilter, setUiWorkflowFilter] = useState<string>("");
  const [uiPhaseFilter, setUiPhaseFilter] = useState<string>("");

  const getArtifactUrl = (
    workflowName: string,
    nodeId: string,
    artifactName: string
  ) => {
    const isDev = process.env.NODE_ENV === "development";
    const basePath = (window as any).BASE_PATH || "";
    const apiBase = isDev ? "http://localhost:3000/api" : `${basePath}/api`;
    return `${apiBase}/artifacts/${workflowName}/${nodeId}/${artifactName}`;
  };

  const handleArtifactClick = async (
    workflowName: string,
    nodeId: string,
    artifactName: string,
    fileNameForDetection: string
  ) => {
    // Determine if it's likely a text file to preview using the underlying file path/key
    const isText = /\.(txt|log|json|yaml|yml|csv|md)$/i.test(
      fileNameForDetection
    );
    const isImage = /\.(png|jpg|jpeg|gif|svg|webp)$/i.test(
      fileNameForDetection
    );

    // If it's not a known text or image format, trigger a direct download
    if (!isText && !isImage) {
      const url = getArtifactUrl(workflowName, nodeId, artifactName);
      // Create a temporary anchor to force download
      const a = document.createElement("a");
      a.href = url;
      a.download = artifactName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      // We don't update selectedArtifact so the preview panel doesn't open
      return;
    }

    setSelectedArtifact({
      workflowName,
      nodeId,
      name: artifactName,
      fileNameForDetection
    });
    setSelectedNodeId(null);
    setLogs("");

    if (isText) {
      setArtifactLoading(true);
      setArtifactContent(null);
      try {
        const url = getArtifactUrl(workflowName, nodeId, artifactName);
        const response = await fetch(url);
        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.message || "Failed to fetch artifact");
        }

        // For text files, we want to prevent massive files from crashing the browser tab.
        // We'll grab the response as a blob first to check size.
        const blob = await response.blob();

        // 5MB limit for inline text preview
        if (blob.size > 5 * 1024 * 1024) {
          setArtifactContent(
            `File is too large (${(blob.size / 1024 / 1024).toFixed(2)} MB) to preview inline.\nPlease use the download button.`
          );
          return;
        }

        const text = await blob.text();
        setArtifactContent(text);
      } catch (err: any) {
        setArtifactContent(`Error: ${err.message}`);
      } finally {
        setArtifactLoading(false);
      }
    } else if (isImage) {
      setArtifactContent(null); // Will use <img> tag with URL
    }
  };

  const handleDelete = async (name: string) => {
    if (
      !window.confirm(`Are you sure you want to delete workflow run ${name}?`)
    )
      return;
    setIsDeleting(true);
    try {
      await deleteExecution(name);
      if (selectedExe?.metadata.name === name) {
        setSelectedExe(null);
      }
      await fetchExecutions();
    } catch (err: any) {
      alert(`Failed to delete: ${err.message || "Unknown error"}`);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleTerminate = async (name: string) => {
    if (
      !window.confirm(
        `Are you sure you want to terminate workflow run ${name}?`
      )
    )
      return;
    try {
      await terminateExecution(name);
      toast.success(`Workflow ${name} termination requested.`);
      await fetchExecutions();
    } catch (err: any) {
      toast.error(`Failed to terminate: ${err.message || "Unknown error"}`);
    }
  };

  const fetchExecutions = async (showLoading = false) => {
    try {
      if (showLoading || isInitialLoadRef.current) setLoading(true);
      const data = await getExecutions();

      // Defensive check: ensure data is an array
      if (!Array.isArray(data)) {
        console.error("Expected array from getExecutions, got:", data);
        setExecutions([]);
        return;
      }

      setExecutions(data);

      // If we have a selected execution, update it from the fresh data
      if (selectedExe) {
        const updated = data.find(
          (e) => e.metadata.name === selectedExe.metadata.name
        );
        if (updated) setSelectedExe(updated);
      } else if (targetRun) {
        // If targetRun is present in URL and we don't have a selected exe, select it
        const target = data.find((e) => e.metadata.name === targetRun);
        if (target) setSelectedExe(target);
      }
      setError(null);
    } catch (err: any) {
      console.warn("Failed to fetch executions:", err);
      if (isInitialLoadRef.current && executions.length === 0) {
        setError(err.message || "Failed to fetch executions");
      }
    } finally {
      isInitialLoadRef.current = false;
      setLoading(false);
    }
  };

  useEffect(() => {
    if (
      targetRun &&
      executions.length > 0 &&
      selectedExe?.metadata.name !== targetRun
    ) {
      const target = executions.find((e) => e.metadata.name === targetRun);
      if (target) {
        setSelectedExe(target);
      }
    }
  }, [targetRun, executions, selectedExe?.metadata.name]);

  const filteredExecutions = useMemo(() => {
    let result = executions;
    if (cronFilter) {
      result = result.filter(
        (exe) =>
          exe.metadata.labels &&
          exe.metadata.labels["workflows.argoproj.io/cron-workflow"] ===
            cronFilter
      );
    }
    if (workflowFilter) {
      result = result.filter(
        (exe) =>
          (exe.metadata.labels &&
            (exe.metadata.labels["workflows.argoproj.io/workflow-template"] ===
              workflowFilter ||
              exe.metadata.labels[
                "workflows.argoproj.io/workflow-template"
              ]?.endsWith(`-${workflowFilter}`) ||
              exe.metadata.labels["workflows.argoproj.io/cron-workflow"] ===
                workflowFilter ||
              exe.metadata.labels[
                "workflows.argoproj.io/cron-workflow"
              ]?.endsWith(`-${workflowFilter}`))) ||
          exe.metadata.name.startsWith(`${workflowFilter}-`) ||
          exe.metadata.name.includes(`-${workflowFilter}-`)
      );
    }
    if (uiWorkflowFilter) {
      result = result.filter((exe) => {
        const templateName =
          exe.metadata.labels?.["workflows.argoproj.io/workflow-template"] ||
          exe.metadata.labels?.["workflows.argoproj.io/cron-workflow"];
        if (
          templateName === uiWorkflowFilter ||
          templateName?.endsWith(`-${uiWorkflowFilter}`)
        )
          return true;
        // Fallback for names if labels missing
        return (
          exe.metadata.name.startsWith(`${uiWorkflowFilter}-`) ||
          exe.metadata.name.includes(`-${uiWorkflowFilter}-`)
        );
      });
    }
    if (uiPhaseFilter) {
      result = result.filter(
        (exe) => (exe.status?.phase || "Pending") === uiPhaseFilter
      );
    }

    // Sort by creationTimestamp descending (newest first)
    return [...result].sort((a, b) => {
      return (
        new Date(b.metadata.creationTimestamp).getTime() -
        new Date(a.metadata.creationTimestamp).getTime()
      );
    });
  }, [executions, cronFilter, workflowFilter, uiWorkflowFilter, uiPhaseFilter]);

  const uniqueWorkflowNames = useMemo(() => {
    const names = new Set<string>();
    executions.forEach((exe) => {
      const templateName =
        exe.metadata.labels?.["workflows.argoproj.io/workflow-template"] ||
        exe.metadata.labels?.["workflows.argoproj.io/cron-workflow"];
      if (templateName) {
        names.add(templateName);
      } else {
        // Guess template name by removing random suffix
        const parts = exe.metadata.name.split("-");
        if (parts.length > 1) {
          parts.pop();
          names.add(parts.join("-"));
        } else {
          names.add(exe.metadata.name);
        }
      }
    });
    return Array.from(names).sort();
  }, [executions]);

  useEffect(() => {
    fetchExecutions(true);
    const interval = setInterval(() => {
      fetchExecutions(false);
    }, 5000); // Refresh every 5s
    return () => clearInterval(interval);
  }, [selectedExe?.metadata.name, runFilter]);

  const [logQuery, setLogQuery] = useState("");

  const fetchLogs = async (
    id: string,
    type: "pod" | "workflow" | "overview" = "pod",
    query?: string,
    isPolling = false
  ) => {
    try {
      if (!isPolling) {
        setLogsLoading(true);
        setLogs("");
        setSelectedArtifact(null);
        setArtifactContent(null);
      }
      setSelectedNodeId(id);

      if (type === "overview") {
        if (selectedExe) {
          const overview = [];
          overview.push(`Workflow: ${selectedExe.metadata.name}`);
          overview.push(`Phase: ${selectedExe.status?.phase}`);
          if (selectedExe.status?.message) {
            overview.push(`Message: ${selectedExe.status.message}`);
          }
          if (selectedExe.status?.startedAt) {
            overview.push(
              `Started: ${new Date(selectedExe.status.startedAt).toLocaleString()}`
            );
          }
          if (selectedExe.status?.finishedAt) {
            overview.push(
              `Finished: ${new Date(selectedExe.status.finishedAt).toLocaleString()}`
            );
          }

          if (selectedExe.status?.conditions) {
            overview.push("\nConditions:");
            selectedExe.status.conditions.forEach((c: any) => {
              overview.push(`- ${c.type}=${c.status}: ${c.message || ""}`);
            });
          }

          // Check for messages in nodes (common for resource quota issues, etc.)
          const nodesWithMessages = Object.values(
            selectedExe.status?.nodes || {}
          ).filter((n: any) => n.message);

          if (nodesWithMessages.length > 0) {
            overview.push("\nNode Messages:");
            nodesWithMessages.forEach((n: any) => {
              const msgObj = parseStatusMessage(selectedExe, n.message);
              overview.push(`- ${n.name}: ${msgObj?.text || n.message}`);
            });
          }

          setLogs(overview.join("\n"));
        }
        return;
      }

      let startTime: string | undefined;
      let endTime: string | undefined;

      if (selectedExe) {
        startTime = selectedExe.status?.startedAt;
        if (type === "pod" && selectedExe.status?.nodes?.[id]) {
          const node = selectedExe.status.nodes[id];
          if (node.startedAt) startTime = node.startedAt;
          if (node.finishedAt) endTime = node.finishedAt;
        } else if (selectedExe.status?.finishedAt) {
          endTime = selectedExe.status.finishedAt;
        }
      }

      // Buffer start time by 24 hours to safely absorb timezone offsets, clock drift, and old runs
      if (startTime) {
        startTime = new Date(
          new Date(startTime).getTime() - 24 * 3600 * 1000
        ).toISOString();
      }

      // Buffer end time by 24 hours to safely absorb timezone offsets and clock drift
      if (endTime) {
        endTime = new Date(
          new Date(endTime).getTime() + 24 * 3600 * 1000
        ).toISOString();
      }

      const workflowName = selectedExe?.metadata.name;
      const data = await getLogs(id, {
        type,
        query,
        startTime,
        endTime,
        workflow: workflowName
      });
      setLogs(data);
    } catch (err: any) {
      if (!isPolling) setLogs("Failed to fetch logs: " + err.message);
    } finally {
      if (!isPolling) setLogsLoading(false);
    }
  };

  // Poll for logs if the selected node is currently running
  useEffect(() => {
    if (!selectedExe || !selectedNodeId) return;

    const node = selectedExe.status?.nodes?.[selectedNodeId];
    if (node && node.phase === "Running" && node.type === "Pod") {
      const interval = setInterval(() => {
        fetchLogs(selectedNodeId, "pod", logQuery, true);
      }, 5000); // Poll every 5 seconds
      return () => clearInterval(interval);
    }
  }, [selectedExe, selectedNodeId, logQuery]);

  const handleLogSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedExe) {
      // If we have a selected node that is a Pod, use its ID, otherwise use the workflow ID
      const activePod = Object.values(selectedExe.status?.nodes || {}).find(
        (n: any) =>
          n.phase === "Running" ||
          n.phase === "Succeeded" ||
          n.phase === "Failed"
      );
      const id = activePod ? (activePod as any).id : selectedExe.metadata.name;
      const type = activePod ? "pod" : "workflow";
      fetchLogs(id, type as any, logQuery);
    }
  };

  const getStatusIcon = (phase: string, size = "h-6 w-6") => {
    switch (phase) {
      case "Succeeded":
        return <CheckCircleIcon className={`${size} text-green-500`} />;
      case "Failed":
      case "Error":
        return <XCircleIcon className={`${size} text-red-500`} />;
      case "Running":
        return (
          <ArrowPathIcon className={`${size} text-blue-500 animate-spin`} />
        );
      case "Pending":
      case "PodInitializing":
        return (
          <ClockIcon className={`${size} text-yellow-500 animate-pulse`} />
        );
      case "Unknown (Loki Only)":
      case "Unknown (Loki)":
        return <CommandLineIcon className={`${size} text-indigo-400`} />;
      default:
        return <ClockIcon className={`${size} text-gray-400`} />;
    }
  };

  if (loading && executions.length === 0)
    return (
      <div className="flex justify-center p-12">
        <Spinner className="w-8 h-8 text-[#004170]" />
      </div>
    );
  if (error && executions.length === 0)
    return (
      <div className="flex flex-col items-center justify-center p-12 space-y-3">
        <p className="text-sm text-red-600">{error}</p>
        <button
          type="button"
          onClick={() => fetchExecutions(true)}
          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#004170] rounded-md hover:bg-[#003155] transition-colors cursor-pointer"
        >
          Retry
        </button>
      </div>
    );

  return (
    <div className="flex flex-col flex-1 h-full bg-gray-50 overflow-hidden min-h-0">
      <header className="bg-white border-b border-gray-200 px-8 py-5 flex justify-between items-center flex-shrink-0 z-10 shadow-sm">
        <div className="flex items-center space-x-5">
          {selectedExe && (
            <button
              onClick={() => {
                const fromPath = location.state?.from;
                if (fromPath) {
                  navigate(fromPath);
                } else {
                  setSelectedExe(null);
                  setLogs("");
                  setSelectedNodeId(null);
                  navigate("/executions", { replace: true });
                }
              }}
              className="p-2 rounded-full border border-gray-200 hover:bg-gray-50 hover:border-gray-300 transition-colors shadow-sm bg-white"
              title="Back"
            >
              <ChevronLeftIcon className="h-5 w-5 text-[#004170]" />
            </button>
          )}
          <div>
            <h1
              onClick={() => {
                if (selectedExe) {
                  setSelectedExe(null);
                  setLogs("");
                  setSelectedNodeId(null);
                }
                navigate("/executions");
              }}
              className={`text-2xl font-bold text-[#004170] ${selectedExe || cronFilter || workflowFilter ? "cursor-pointer hover:opacity-80 transition-opacity" : ""}`}
            >
              {selectedExe
                ? selectedExe.metadata.name
                : cronFilter
                  ? `Executions for ${cronFilter}`
                  : "Workflow Executions"}
            </h1>
            <p className="text-xs text-gray-500 mt-0.5">
              {selectedExe
                ? `Live logs, step details, and pod outputs for run: ${selectedExe.metadata.name}`
                : "Monitor active, historical, and scheduled workflow runs"}
            </p>
          </div>
        </div>
        <div className="flex space-x-2">
          {selectedExe && selectedExe.status?.phase.includes("Loki") && (
            <button
              onClick={() => fetchLogs(selectedExe.metadata.name, "workflow")}
              className="px-4 py-2 text-sm font-medium text-indigo-600 bg-white border border-indigo-300 rounded hover:bg-indigo-50 transition-colors flex items-center shadow-sm"
            >
              <CommandLineIcon className="h-4 w-4 mr-2" />
              Refresh All Logs
            </button>
          )}
          <button
            onClick={() => fetchExecutions()}
            className="p-2 rounded-full border border-gray-200 hover:bg-gray-50 transition-colors bg-white shadow-sm"
            title="Refresh"
          >
            <ArrowPathIcon className="h-5 w-5 text-gray-600" />
          </button>
        </div>
      </header>

      <div className="flex-1 p-8 max-w-7xl mx-auto w-full flex flex-col overflow-hidden min-h-0">
        {!selectedExe && (
          <div className="flex space-x-4 mb-4 flex-shrink-0 bg-gray-50 p-4 rounded-md border border-gray-200">
            <div className="flex flex-col">
              <label className="text-xs text-gray-500 font-medium mb-1">
                Source Workflow
              </label>
              <select
                value={uiWorkflowFilter}
                onChange={(e) => setUiWorkflowFilter(e.target.value)}
                className="border border-gray-300 text-sm rounded px-3 py-1.5 focus:outline-none focus:border-[#004170] bg-white min-w-[200px]"
              >
                <option value="">All Workflows</option>
                {uniqueWorkflowNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col">
              <label className="text-xs text-gray-500 font-medium mb-1">
                Status
              </label>
              <select
                value={uiPhaseFilter}
                onChange={(e) => setUiPhaseFilter(e.target.value)}
                className="border border-gray-300 text-sm rounded px-3 py-1.5 focus:outline-none focus:border-[#004170] bg-white min-w-[150px]"
              >
                <option value="">All Statuses</option>
                <option value="Succeeded">Succeeded</option>
                <option value="Running">Running</option>
                <option value="Failed">Failed</option>
                <option value="Error">Error</option>
                <option value="Pending">Pending</option>
              </select>
            </div>
          </div>
        )}

        {!selectedExe ? (
          <div className="bg-white shadow overflow-y-auto sm:rounded-md border border-gray-200 flex-1 min-h-0 mb-6">
            <ul className="divide-y divide-gray-200">
              {filteredExecutions.map((exe) => (
                <li key={exe.metadata.name}>
                  <div
                    className="px-6 py-4 flex items-center justify-between hover:bg-[#f8fbfc] transition-colors cursor-pointer"
                    onClick={() => {
                      setSelectedExe(exe);
                      navigate(`/executions/${exe.metadata.name}`);
                    }}
                  >
                    <div className="flex items-center min-w-0 flex-1">
                      <div className="flex-shrink-0">
                        {getStatusIcon(
                          exe.status?.phase || "Pending",
                          "h-8 w-8"
                        )}
                      </div>
                      <div className="ml-4 flex-1">
                        <div className="flex items-center space-x-2">
                          <p className="text-sm font-medium text-[#004170] truncate">
                            {exe.metadata.name}
                          </p>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium border ${getPhaseBadgeClass(
                              exe.status?.phase
                            )}`}
                          >
                            {exe.status?.phase || "Pending"}
                          </span>
                        </div>
                        <div className="flex items-center mt-1 space-x-4">
                          <p className="flex items-center text-xs text-gray-500">
                            <ClockIcon className="flex-shrink-0 mr-1.5 h-3.5 w-3.5 text-gray-400" />
                            Created:{" "}
                            {new Date(
                              exe.metadata.creationTimestamp
                            ).toLocaleString()}
                          </p>
                        </div>
                        {(() => {
                          const msgObj = parseStatusMessage(exe);
                          if (!msgObj) return null;
                          return (
                            <p
                              className={`text-[10px] mt-1 italic break-all max-w-full max-h-16 overflow-y-auto block ${
                                msgObj.type === "warning"
                                  ? "text-yellow-600 dark:text-yellow-400"
                                  : "text-red-600 dark:text-red-400"
                              }`}
                              title={msgObj.original}
                            >
                              {msgObj.text}
                            </p>
                          );
                        })()}
                      </div>
                    </div>
                    <div className="ml-4 flex-shrink-0 flex items-center space-x-2">
                      {exe.status?.phase === "Running" && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTerminate(exe.metadata.name);
                          }}
                          className="inline-flex items-center px-3 py-1.5 border border-orange-300 shadow-sm text-xs font-medium rounded text-orange-700 bg-white hover:bg-orange-50 transition-colors z-10"
                          title="Terminate Workflow"
                        >
                          <StopIcon className="h-4 w-4" aria-hidden="true" />
                          <span className="sr-only">Terminate</span>
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(exe.metadata.name);
                        }}
                        disabled={isDeleting}
                        className="inline-flex items-center px-3 py-1.5 border border-red-300 shadow-sm text-xs font-medium rounded text-red-700 bg-white hover:bg-red-50 transition-colors z-10"
                        title="Delete Execution"
                      >
                        <TrashIcon className="h-4 w-4" aria-hidden="true" />
                        <span className="sr-only">Delete</span>
                      </button>
                    </div>
                  </div>
                </li>
              ))}
              {filteredExecutions.length === 0 && (
                <li className="px-4 py-8 text-center text-gray-500">
                  No executions found.
                </li>
              )}
            </ul>
          </div>
        ) : (
          <div className="flex flex-col flex-1 space-y-6 overflow-hidden min-h-0 pb-4">
            <div className="bg-white border border-gray-200 rounded-lg p-6 shadow-sm flex-shrink-0">
              <div className="flex justify-between items-start">
                <div>
                  <p className="text-sm text-gray-500">
                    Status:{" "}
                    <span className="font-semibold text-gray-900">
                      {selectedExe.status?.phase}
                    </span>
                  </p>
                  {(() => {
                    const msgObj = parseStatusMessage(selectedExe);
                    if (!msgObj) return null;
                    return (
                      <p
                        className={`text-xs font-medium mt-2 p-2.5 rounded border break-all max-h-32 overflow-y-auto ${
                          msgObj.type === "warning"
                            ? "text-yellow-700 bg-yellow-50 border-yellow-200"
                            : "text-red-600 bg-red-50 border-red-100"
                        }`}
                        title={msgObj.original}
                      >
                        {msgObj.text}
                      </p>
                    );
                  })()}
                  <p className="text-xs text-gray-400 mt-1">
                    Namespace: {selectedExe.metadata.namespace}
                  </p>
                </div>
                <div className="flex flex-col items-end space-y-2">
                  <div className="text-right text-xs text-gray-400">
                    <p>
                      Started:{" "}
                      {new Date(
                        selectedExe.status?.startedAt || ""
                      ).toLocaleString()}
                    </p>
                    {selectedExe.status?.finishedAt && (
                      <p>
                        Finished:{" "}
                        {new Date(
                          selectedExe.status.finishedAt
                        ).toLocaleString()}
                      </p>
                    )}
                  </div>
                  <div className="flex space-x-2">
                    {selectedExe.status?.phase === "Running" && (
                      <button
                        onClick={() =>
                          handleTerminate(selectedExe.metadata.name)
                        }
                        className="inline-flex items-center px-2.5 py-1.5 border border-transparent shadow-sm text-xs font-medium rounded text-white bg-orange-600 hover:bg-orange-700 focus:outline-none transition-colors"
                      >
                        <StopIcon className="h-4 w-4 mr-1" aria-hidden="true" />
                        Terminate
                      </button>
                    )}
                    <button
                      onClick={() => handleDelete(selectedExe.metadata.name)}
                      disabled={isDeleting}
                      className="inline-flex items-center px-2.5 py-1.5 border border-red-300 shadow-sm text-xs font-medium rounded text-red-700 bg-white hover:bg-red-50 focus:outline-none transition-colors"
                    >
                      <TrashIcon className="h-4 w-4 mr-1" aria-hidden="true" />
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1 flex overflow-hidden min-h-0 space-x-6 pb-2">
              {/* Steps List */}
              <div className="w-1/3 bg-white border border-gray-200 rounded-lg overflow-hidden flex flex-col shadow-sm min-h-0">
                <div className="p-4 bg-gray-50 border-b border-gray-200 font-medium text-gray-700 flex-shrink-0">
                  Nodes / Steps
                </div>
                <div className="flex-1 overflow-y-auto">
                  <ul className="divide-y divide-gray-100">
                    <li
                      className={`p-3 hover:bg-gray-50 transition-colors cursor-pointer ${selectedNodeId === "workflow-overview" ? "bg-blue-50" : ""}`}
                      onClick={() => fetchLogs("workflow-overview", "overview")}
                    >
                      <div className="flex items-center space-x-2">
                        <CommandLineIcon className="h-4 w-4 text-blue-500" />
                        <span className="text-sm font-bold text-gray-700">
                          Workflow Overview
                        </span>
                      </div>
                    </li>
                    {(() => {
                      const nodes = selectedExe.status?.nodes || {};
                      const rootNode = Object.values(nodes).find(
                        (n: any) => n.name === selectedExe.metadata.name
                      );
                      if (!rootNode) return null;

                      const orderedNodes: any[] = [];
                      const seen = new Set();

                      const traverse = (id: string, depth: number) => {
                        if (seen.has(id)) return;
                        seen.add(id);
                        const node = nodes[id];
                        if (!node) return;
                        orderedNodes.push({ ...node, id, depth });
                        if (node.children) {
                          node.children.forEach((childId: string) =>
                            traverse(childId, depth + 1)
                          );
                        }
                      };

                      traverse((rootNode as any).id, 0);

                      return orderedNodes.map((node: any) => {
                        let cleanName = node.name.startsWith(
                          selectedExe.metadata.name
                        )
                          ? node.name === selectedExe.metadata.name
                            ? "Workflow Root"
                            : node.name
                                .substring(selectedExe.metadata.name.length)
                                .replace(/^[.-]/, "")
                          : node.name;

                        // Clean up step indices (e.g. "[0].print-timestamp" -> "print-timestamp")
                        cleanName = cleanName.replace(/^\[\d+\]\./, "");

                        // Format step group names (e.g. "[0]" -> "Step Group #1")
                        if (
                          node.type === "StepGroup" &&
                          /^\[\d+\]$/.test(cleanName)
                        ) {
                          const index = cleanName.match(/\d+/)?.[0];
                          if (index !== undefined) {
                            cleanName = `Step Group #${Number(index) + 1}`;
                          }
                        }

                        const artifacts = [
                          ...(node.inputs?.artifacts || []).map((a: any) => ({
                            ...a,
                            _type: "input"
                          })),
                          ...(node.outputs?.artifacts || []).map((a: any) => ({
                            ...a,
                            _type: "output"
                          }))
                        ];

                        const isRoot =
                          selectedExe && node.id === selectedExe.metadata.name;

                        return (
                          <React.Fragment key={node.id}>
                            <li
                              className={`p-3 hover:bg-gray-50 transition-colors cursor-pointer ${selectedNodeId === node.id ? "bg-blue-50" : ""}`}
                              style={{
                                paddingLeft: `${node.depth * 1.5 + 0.75}rem`
                              }}
                              onClick={() => {
                                setSelectedNodeId(node.id);
                                if (isRoot) {
                                  fetchLogs(node.id, "workflow");
                                } else if (
                                  node.type !== "StepGroup" &&
                                  node.type !== "DAG"
                                ) {
                                  fetchLogs(node.id, "pod");
                                } else {
                                  setLogs(`Logs are only available for actual step executions (Pods).

                      Node: ${node.name}
                      Type: ${node.type}
                      Phase: ${node.phase}`);
                                }
                              }}
                            >
                              <div className="flex items-center justify-between">
                                <div className="flex items-center space-x-2">
                                  {getStatusIcon(node.phase, "h-4 w-4")}
                                  <span className="text-sm font-medium text-gray-700 truncate max-w-[200px]">
                                    {cleanName}
                                  </span>
                                  <span className="text-[10px] text-gray-400 font-mono">
                                    ({node.type})
                                  </span>
                                </div>
                                {(isRoot ||
                                  (node.type !== "StepGroup" &&
                                    node.type !== "DAG")) && (
                                  <div className="flex space-x-1">
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        fetchLogs(
                                          node.id,
                                          isRoot ? "workflow" : "pod"
                                        );
                                      }}
                                      className="p-1 rounded hover:bg-gray-200 text-gray-500 transition-colors"
                                      title="View Logs"
                                    >
                                      <CommandLineIcon className="h-4 w-4" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </li>
                            {artifacts.map((art: any, idx: number) => {
                              const fileNameForDetection =
                                art.path ||
                                (art.s3 && art.s3.key) ||
                                (art.gcs && art.gcs.key) ||
                                art.name;

                              const isImage =
                                /\.(png|jpg|jpeg|gif|svg|webp)$/i.test(
                                  fileNameForDetection
                                );
                              const isText =
                                /\.(txt|log|json|yaml|yml|csv|md)$/i.test(
                                  fileNameForDetection
                                );

                              return (
                                <li
                                  key={`${node.id}-art-${idx}`}
                                  className={`p-2 hover:bg-gray-50 transition-colors cursor-pointer border-l-2 border-transparent`}
                                  style={{
                                    paddingLeft: `${(node.depth + 1) * 1.5 + 0.75}rem`
                                  }}
                                  onClick={() =>
                                    handleArtifactClick(
                                      selectedExe.metadata.name,
                                      node.id,
                                      art.name,
                                      fileNameForDetection
                                    )
                                  }
                                >
                                  <div className="flex items-center justify-between group">
                                    <div className="flex items-center space-x-2">
                                      {isImage ? (
                                        <PhotoIcon className="h-3.5 w-3.5 text-purple-500" />
                                      ) : isText ? (
                                        <DocumentTextIcon className="h-3.5 w-3.5 text-blue-500" />
                                      ) : (
                                        <DocumentIcon className="h-3.5 w-3.5 text-gray-400" />
                                      )}
                                      <div className="flex flex-col">
                                        <span
                                          className="text-xs text-gray-600 truncate max-w-[150px]"
                                          title={art.name}
                                        >
                                          {art.name}
                                        </span>
                                        {fileNameForDetection !== art.name && (
                                          <span
                                            className="text-[9px] text-gray-400 truncate max-w-[150px]"
                                            title={fileNameForDetection}
                                          >
                                            {fileNameForDetection
                                              .split("/")
                                              .pop()}
                                          </span>
                                        )}
                                      </div>
                                      <span className="text-[9px] px-1 bg-gray-100 text-gray-500 rounded uppercase">
                                        {art._type}
                                      </span>
                                    </div>
                                    <a
                                      href={getArtifactUrl(
                                        selectedExe.metadata.name,
                                        node.id,
                                        art.name
                                      )}
                                      download={art.name}
                                      onClick={(e) => e.stopPropagation()}
                                      className="p-1 rounded hover:bg-gray-200 text-gray-400 hover:text-gray-600 opacity-0 group-hover:opacity-100 transition-all"
                                      title="Download"
                                    >
                                      <ArrowDownTrayIcon className="h-3.5 w-3.5" />
                                    </a>
                                  </div>
                                </li>
                              );
                            })}
                          </React.Fragment>
                        );
                      });
                    })()}
                  </ul>
                </div>
              </div>

              {/* Logs / Artifact / Details Panel */}
              <div className="w-2/3 bg-[#1e1e1e] rounded-lg overflow-hidden flex flex-col shadow-lg border border-gray-800 min-h-0">
                <div className="p-4 bg-gray-900 border-b border-gray-800 font-medium text-gray-300 flex justify-between items-center flex-shrink-0">
                  <div className="flex items-center space-x-4">
                    <div className="flex items-center space-x-2">
                      {selectedArtifact ? (
                        <>
                          <DocumentIcon className="h-4 w-4 text-indigo-400" />
                          <span>Artifact Preview: {selectedArtifact.name}</span>
                        </>
                      ) : (
                        <div className="flex bg-gray-800 p-1 rounded-md">
                          <button
                            onClick={() => setViewType("logs")}
                            className={`px-3 py-1 text-xs font-medium rounded transition-colors flex items-center ${viewType === "logs" ? "bg-gray-700 text-white shadow-sm" : "text-gray-400 hover:text-gray-200"}`}
                          >
                            <CommandLineIcon className="h-3.5 w-3.5 mr-1.5" />
                            Logs
                          </button>
                          <button
                            onClick={() => setViewType("details")}
                            className={`px-3 py-1 text-xs font-medium rounded transition-colors flex items-center ${viewType === "details" ? "bg-gray-700 text-white shadow-sm" : "text-gray-400 hover:text-gray-200"}`}
                          >
                            <ListBulletIcon className="h-3.5 w-3.5 mr-1.5" />
                            Details
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    {!selectedArtifact && viewType === "logs" && (
                      <form onSubmit={handleLogSearch} className="relative">
                        <input
                          type="text"
                          value={logQuery}
                          onChange={(e) => setLogQuery(e.target.value)}
                          placeholder="Filter logs..."
                          className="bg-gray-800 border border-gray-700 text-gray-300 text-xs rounded px-2 py-1 focus:outline-none focus:border-blue-500 w-32 md:w-48"
                        />
                        <button type="submit" className="hidden"></button>
                      </form>
                    )}
                    {selectedArtifact && (
                      <a
                        href={getArtifactUrl(
                          selectedArtifact.workflowName,
                          selectedArtifact.nodeId,
                          selectedArtifact.name
                        )}
                        download={selectedArtifact.name}
                        className="px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs rounded border border-gray-700 flex items-center transition-colors"
                      >
                        <ArrowDownTrayIcon className="h-3 w-3 mr-1" />
                        Download
                      </a>
                    )}
                    {(logsLoading || artifactLoading) && (
                      <Spinner className="w-4 h-4 text-blue-500" />
                    )}
                  </div>
                </div>
                <div className="flex-1 p-4 font-mono text-xs overflow-y-auto min-h-0">
                  {selectedArtifact ? (
                    artifactLoading ? (
                      <div className="flex items-center space-x-2 text-gray-500">
                        <Spinner className="w-3 h-3" />
                        <span>Loading artifact...</span>
                      </div>
                    ) : artifactContent ? (
                      <div className="bg-[#111] p-4 rounded border border-gray-800 text-gray-300 overflow-x-auto whitespace-pre">
                        {artifactContent}
                      </div>
                    ) : /\.(png|jpg|jpeg|gif|svg|webp)$/i.test(
                        selectedArtifact.fileNameForDetection || ""
                      ) ? (
                      <div className="flex flex-col items-center justify-center h-full bg-[#111] rounded border border-gray-800 p-4">
                        <div
                          className="relative border border-gray-600 bg-white"
                          style={{
                            backgroundImage:
                              "linear-gradient(45deg, #ccc 25%, transparent 25%), linear-gradient(-45deg, #ccc 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #ccc 75%), linear-gradient(-45deg, transparent 75%, #ccc 75%)",
                            backgroundSize: "20px 20px",
                            backgroundPosition:
                              "0 0, 0 10px, 10px -10px, -10px 0px"
                          }}
                        >
                          <img
                            src={getArtifactUrl(
                              selectedArtifact.workflowName,
                              selectedArtifact.nodeId,
                              selectedArtifact.name
                            )}
                            alt={selectedArtifact.name}
                            className="max-w-full max-h-full object-contain shadow-2xl min-w-[50px] min-h-[50px]"
                          />
                        </div>
                        <p className="mt-4 text-gray-500 text-[10px]">
                          {selectedArtifact.name}
                        </p>
                      </div>
                    ) : (
                      <div className="text-gray-500 italic p-4 text-center">
                        Preview not available for this file type.
                        <br />
                        <a
                          href={getArtifactUrl(
                            selectedArtifact.workflowName,
                            selectedArtifact.nodeId,
                            selectedArtifact.name
                          )}
                          download={selectedArtifact.name}
                          className="text-blue-400 hover:underline mt-2 inline-block"
                        >
                          Download {selectedArtifact.name}
                        </a>
                      </div>
                    )
                  ) : viewType === "details" ? (
                    <div className="space-y-8 text-gray-300">
                      {/* Execution Parameters */}
                      <div>
                        <h4 className="flex items-center text-sm font-bold text-blue-400 mb-4 uppercase tracking-wider">
                          <InboxStackIcon className="w-4 h-4 mr-2" />
                          Input Parameters
                        </h4>
                        {selectedExe?.spec?.arguments?.parameters ? (
                          <div className="grid grid-cols-1 gap-2">
                            {selectedExe.spec.arguments.parameters.map(
                              (p: any) => (
                                <div
                                  key={p.name}
                                  className="bg-gray-800/50 rounded p-3 border border-gray-700 flex justify-between items-center"
                                >
                                  <span className="font-semibold text-gray-400">
                                    {p.name}
                                  </span>
                                  <span className="text-blue-300 font-mono break-all ml-4">
                                    {p.value}
                                  </span>
                                </div>
                              )
                            )}
                          </div>
                        ) : (
                          <p className="text-gray-500 italic">No parameters.</p>
                        )}
                      </div>

                      {/* Resources Consumption */}
                      <div>
                        <h4 className="flex items-center text-sm font-bold text-green-400 mb-4 uppercase tracking-wider">
                          <CpuChipIcon className="w-4 h-4 mr-2" />
                          Resource Usage & Peak Maxima
                        </h4>

                        {/* Peak Resource Usage */}
                        {executionMetrics && executionMetrics.available && (
                          <div className="mb-6 bg-gradient-to-r from-gray-900 to-gray-800 rounded-lg p-5 border border-blue-500/30 shadow-md">
                            <div className="flex items-center justify-between mb-4">
                              <h5 className="text-xs font-bold text-blue-400 uppercase tracking-wider flex items-center">
                                <CpuChipIcon className="w-4 h-4 mr-1.5" />
                                Peak Resource Usage
                                <InfoButton text="Metrics are sampled periodically (every 15–30s). Extremely short tasks (<5s) may show <1m if no scraping interval delta was captured during execution." />
                              </h5>
                              <span className="text-[10px] text-blue-300 bg-blue-950/80 px-2.5 py-0.5 rounded border border-blue-700 font-mono">
                                Peak Maxima
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              {/* Peak CPU */}
                              <div className="bg-gray-800/80 rounded-lg p-4 border border-gray-700/80">
                                <div className="flex justify-between items-start mb-1">
                                  <span className="text-[10px] text-gray-400 uppercase font-bold">
                                    Peak CPU Usage (Max Cores)
                                  </span>
                                  {executionMetrics.cpuLimitsCores > 0 && (
                                    <span className="text-[10px] text-blue-300 font-mono">
                                      Limit:{" "}
                                      {formatCpu(
                                        executionMetrics.cpuLimitsCores
                                      )}
                                    </span>
                                  )}
                                </div>
                                <div className="text-2xl font-extrabold text-blue-400 font-mono">
                                  {formatCpu(executionMetrics.peakCpuCores)}
                                </div>
                                {executionMetrics.cpuLimitsCores > 0 && (
                                  <div className="mt-2 w-full bg-gray-700 rounded-full h-1.5">
                                    <div
                                      className={`h-1.5 rounded-full ${
                                        executionMetrics.peakCpuCores /
                                          executionMetrics.cpuLimitsCores >
                                        0.9
                                          ? "bg-red-500"
                                          : "bg-blue-500"
                                      }`}
                                      style={{
                                        width: `${Math.min(
                                          100,
                                          (executionMetrics.peakCpuCores /
                                            executionMetrics.cpuLimitsCores) *
                                            100
                                        )}%`
                                      }}
                                    />
                                  </div>
                                )}
                              </div>

                              {/* Peak Memory */}
                              <div className="bg-gray-800/80 rounded-lg p-4 border border-gray-700/80">
                                <div className="flex justify-between items-start mb-1">
                                  <span className="text-[10px] text-gray-400 uppercase font-bold">
                                    Peak RAM Usage (Max Working Set)
                                  </span>
                                  {executionMetrics.memoryLimitsBytes > 0 && (
                                    <span className="text-[10px] text-emerald-300 font-mono">
                                      Limit:{" "}
                                      {formatMemory(
                                        executionMetrics.memoryLimitsBytes
                                      )}
                                    </span>
                                  )}
                                </div>
                                <div className="text-2xl font-extrabold text-emerald-400 font-mono">
                                  {formatMemory(
                                    executionMetrics.peakMemoryBytes
                                  )}
                                </div>
                                {executionMetrics.memoryLimitsBytes > 0 && (
                                  <div className="mt-2 w-full bg-gray-700 rounded-full h-1.5">
                                    <div
                                      className={`h-1.5 rounded-full ${
                                        executionMetrics.peakMemoryBytes /
                                          executionMetrics.memoryLimitsBytes >
                                        0.9
                                          ? "bg-red-500"
                                          : "bg-emerald-500"
                                      }`}
                                      style={{
                                        width: `${Math.min(
                                          100,
                                          (executionMetrics.peakMemoryBytes /
                                            executionMetrics.memoryLimitsBytes) *
                                            100
                                        )}%`
                                      }}
                                    />
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                        {selectedExe?.status?.resourcesDuration ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {Object.entries(
                              selectedExe.status.resourcesDuration
                            ).map(([res, duration]: [string, any]) => {
                              let formattedValue = `${duration}s`;
                              if (duration > 3600) {
                                formattedValue = `${(duration / 3600).toFixed(2)}h`;
                              } else if (duration > 60) {
                                formattedValue = `${(duration / 60).toFixed(2)}m`;
                              }

                              return (
                                <div
                                  key={res}
                                  className="bg-gray-800/50 rounded-lg p-4 border border-gray-700 flex flex-col"
                                >
                                  <span className="text-[10px] text-gray-500 uppercase font-bold mb-1">
                                    {res}
                                  </span>
                                  <span className="text-xl font-bold text-white font-mono">
                                    {formattedValue}
                                  </span>
                                  <span className="text-[10px] text-gray-500 mt-1">
                                    Total {res} duration
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="bg-gray-800/30 rounded p-6 text-center border border-dashed border-gray-700">
                            <p className="text-gray-500 italic">
                              Resource duration metrics not yet available.
                            </p>
                            <p className="text-[10px] text-gray-600 mt-1">
                              Argo calculates these upon step/workflow
                              completion.
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Node Specific Details */}
                      {selectedNodeId &&
                        selectedNodeId !== "workflow-overview" &&
                        selectedExe?.status?.nodes?.[selectedNodeId] && (
                          <div>
                            <h4 className="flex items-center text-sm font-bold text-purple-400 mb-4 uppercase tracking-wider">
                              <DocumentTextIcon className="w-4 h-4 mr-2" />
                              Step Details:{" "}
                              {selectedExe.status.nodes[selectedNodeId].name
                                .split(".")
                                .pop()}
                            </h4>
                            <div className="bg-gray-800/50 rounded p-4 border border-gray-700 space-y-3">
                              <div className="flex justify-between">
                                <span className="text-gray-500">Phase:</span>
                                <span
                                  className={`font-bold ${getPhaseTextClass(
                                    selectedExe.status.nodes[selectedNodeId]
                                      ?.phase
                                  )}`}
                                >
                                  {
                                    selectedExe.status.nodes[selectedNodeId]
                                      .phase
                                  }
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-gray-500">Started:</span>
                                <span>
                                  {new Date(
                                    selectedExe.status.nodes[selectedNodeId]
                                      .startedAt
                                  ).toLocaleString()}
                                </span>
                              </div>
                              {selectedExe.status.nodes[selectedNodeId]
                                .finishedAt && (
                                <div className="flex justify-between">
                                  <span className="text-gray-500">
                                    Finished:
                                  </span>
                                  <span>
                                    {new Date(
                                      selectedExe.status.nodes[selectedNodeId]
                                        .finishedAt
                                    ).toLocaleString()}
                                  </span>
                                </div>
                              )}
                              {selectedExe.status.nodes[selectedNodeId]
                                .message &&
                                (() => {
                                  const msgObj = parseStatusMessage(
                                    selectedExe,
                                    selectedExe.status.nodes[selectedNodeId]
                                      .message
                                  );
                                  if (!msgObj) return null;
                                  return (
                                    <div className="mt-4 pt-4 border-t border-gray-700">
                                      <span
                                        className={`text-xs font-bold block mb-2 ${
                                          msgObj.type === "warning"
                                            ? "text-yellow-400"
                                            : "text-red-400"
                                        }`}
                                      >
                                        Message:
                                      </span>
                                      <p
                                        className="text-xs text-gray-300 whitespace-pre-wrap"
                                        title={msgObj.original}
                                      >
                                        {msgObj.text}
                                      </p>
                                    </div>
                                  );
                                })()}
                              {selectedExe.status.nodes[selectedNodeId]
                                .resourcesDuration && (
                                <div className="mt-4 pt-4 border-t border-gray-700">
                                  <span className="text-xs font-bold text-gray-400 block mb-2">
                                    Step Resource Usage:
                                  </span>
                                  <div className="grid grid-cols-2 gap-2">
                                    {Object.entries(
                                      selectedExe.status.nodes[selectedNodeId]
                                        .resourcesDuration
                                    ).map(([res, dur]: [string, any]) => (
                                      <div
                                        key={res}
                                        className="text-xs flex justify-between bg-black/20 p-2 rounded"
                                      >
                                        <span className="text-gray-500">
                                          {res}:
                                        </span>
                                        <span className="text-white font-mono">
                                          {dur}s
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Step Level Peak Usage */}
                              {stepMetrics && stepMetrics.available && (
                                <div className="mt-4 pt-4 border-t border-gray-700">
                                  <span className="text-xs font-bold text-blue-400 block mb-2 uppercase tracking-wider flex items-center">
                                    <CpuChipIcon className="w-3.5 h-3.5 mr-1" />
                                    Step Peak Usage
                                  </span>
                                  <div className="grid grid-cols-2 gap-2 bg-black/30 p-3 rounded border border-blue-500/20">
                                    <div>
                                      <span className="text-[10px] text-gray-400 block mb-0.5">
                                        Peak CPU
                                      </span>
                                      <span className="text-sm font-extrabold text-blue-400 font-mono">
                                        {formatCpu(stepMetrics.peakCpuCores)}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[10px] text-gray-400 block mb-0.5">
                                        Peak RAM
                                      </span>
                                      <span className="text-sm font-extrabold text-emerald-400 font-mono">
                                        {formatMemory(
                                          stepMetrics.peakMemoryBytes
                                        )}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                    </div>
                  ) : logsLoading ? (
                    <div className="flex items-center space-x-2 text-gray-500">
                      <Spinner className="w-3 h-3" />
                      <span>Fetching logs...</span>
                    </div>
                  ) : logs ? (
                    <div className="flex flex-col whitespace-pre-wrap">
                      {logs.split("\n").map((line, idx) => {
                        const isSystem = [
                          "Starting Workflow Executor",
                          "Using executor retry strategy",
                          "Start loading input artifacts",
                          "No Script output reference",
                          "Capturing script output ignored",
                          "No output parameters",
                          "No output artifacts",
                          "stopping progress monitor",
                          "Deadline monitor stopped",
                          "Starting deadline monitor",
                          "Main container completed",
                          "sub-process exited",
                          "Alloc=",
                          "TotalAlloc",
                          "Goroutines",
                          "Executor initialized",
                          "waiting for signals",
                          "file signal handler",
                          "context cancellation",
                          "context canceled"
                        ].some((phrase) =>
                          line.toLowerCase().includes(phrase.toLowerCase())
                        );

                        return (
                          <span
                            key={idx}
                            className={
                              isSystem ? "text-gray-500" : "text-green-400"
                            }
                          >
                            {line}
                          </span>
                        );
                      })}
                    </div>
                  ) : selectedNodeId ? (
                    <div className="text-gray-500 italic">
                      No logs found for this node. They may have been rotated or
                      expired.
                    </div>
                  ) : (
                    <div className="text-gray-500">
                      Select a pod node to view logs.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ExecutionsView;
