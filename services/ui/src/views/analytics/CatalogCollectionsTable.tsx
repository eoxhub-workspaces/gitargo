import React, { useState, useMemo } from "react";
import {
  CircleStackIcon,
  GlobeAltIcon,
  MagnifyingGlassIcon,
  CheckCircleIcon,
  ArrowTopRightOnSquareIcon,
  CommandLineIcon,
  PencilSquareIcon,
  ChartBarIcon
} from "@heroicons/react/24/outline";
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
import Modal from "../../components/Modal";
import {
  CatalogCollectionItem,
  CatalogCollectionsResponse
} from "../../utils/api";

export interface CatalogCollectionsTableProps {
  data: CatalogCollectionsResponse | null;
  loading?: boolean;
}

/**
 * Resolves the public workspace base URL (e.g. https://workspace.hub-test-ws1.hub-test.eox.at/gitargo-dev).
 * When running inside an iframe, it extracts the parent origin and path from document.referrer,
 * or transforms the reverse proxy path /services/eoxhub-gateway/<workspace>/<app> into the workspace subdomain.
 */
export const getWorkspaceBaseUrl = (): string => {
  if (typeof window === "undefined") return "/gitargo";

  // 1. Explicit config override if provided
  if ((window as any).WORKSPACE_BASE_URL)
    return (window as any).WORKSPACE_BASE_URL;

  // 2. Derive from document.referrer when embedded inside an iframe
  if (typeof document !== "undefined" && document.referrer) {
    try {
      const refUrl = new URL(document.referrer);
      if (refUrl.origin) {
        const app = window.location.pathname.includes("gitargo-dev")
          ? "gitargo-dev"
          : "gitargo";
        const refPath = refUrl.pathname.replace(/\/+$/, "");
        if (refPath.endsWith(app)) {
          return `${refUrl.origin}${refPath}`;
        }
        return `${refUrl.origin}/${app}`;
      }
    } catch {
      // ignore URL parsing error
    }
  }

  // 3. Fallback: transform reverse proxy path /services/eoxhub-gateway/<workspace>/<app>
  const matchGateway = window.location.pathname.match(
    /\/services\/eoxhub-gateway\/([^/]+)\/([^/]+)/
  );
  if (matchGateway && window.location.host) {
    const wsName = matchGateway[1]; // e.g. "hub-test-ws1"
    const appName = matchGateway[2]; // e.g. "gitargo-dev"
    const host = window.location.host;
    const protocol = window.location.protocol;
    return `${protocol}//workspace.${wsName}.${host}/${appName}`;
  }

  // 4. Default: fallback to pathname-based prefix
  const current = (
    window.BASE_PATH ||
    window.location.pathname ||
    ""
  ).toLowerCase();
  if (current.includes("-dev") || current.includes("gitargo-dev")) {
    return "/gitargo-dev";
  }
  if (current.includes("gitargo")) {
    return "/gitargo";
  }
  return "/gitargo";
};

/**
 * Dynamically resolves GitArgo's base pathname (e.g. /gitargo-dev or /gitargo).
 */
export const getGitargoBasePath = (): string => {
  return getWorkspaceBaseUrl();
};

export const CatalogCollectionsTable: React.FC<
  CatalogCollectionsTableProps
> = ({ data, loading = false }) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTheme, setSelectedTheme] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState<
    "all" | "managed" | "external" | "workflows"
  >("all");
  const [sortBy, setSortBy] = useState<
    "id" | "title" | "items" | "accesses" | "created" | "updated"
  >("id");
  const [sortAsc, setSortAsc] = useState(true);

  // Modals state
  const [selectedCollectionForModal, setSelectedCollectionForModal] =
    useState<CatalogCollectionItem | null>(null);
  const [showOverviewModal, setShowOverviewModal] = useState(false);
  const [overviewMetric, setOverviewMetric] = useState<"collections" | "items">(
    "collections"
  );

  const collections = data?.collections || [];
  const workspaceUrl = getWorkspaceBaseUrl();

  const navigateTopOrTab = (
    e: React.MouseEvent<HTMLAnchorElement>,
    targetUrl: string
  ) => {
    // If the user Cmd/Ctrl/middle-clicked, allow native new-tab behavior
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) {
      return;
    }

    // Attempt to navigate the parent/top window if inside an iframe
    if (
      typeof window !== "undefined" &&
      window.top &&
      window.top !== window.self
    ) {
      try {
        window.top.location.href = targetUrl;
        e.preventDefault();
      } catch {
        // Cross-origin / sandbox security blocks setting top.location;
        // let the default anchor target="_blank" open cleanly in a new tab
      }
    }
  };

  // Extract all distinct themes dynamically from collections
  const availableThemes = useMemo(() => {
    const themeSet = new Set<string>();
    for (const c of collections) {
      for (const t of c.themes || []) {
        if (t) themeSet.add(t);
      }
    }
    return Array.from(themeSet).sort();
  }, [collections]);

  const managedCount = useMemo(
    () => collections.filter((c) => c.managed).length,
    [collections]
  );
  const summaryTrend = data?.summaryTrend || [];

  // Robust 30-day history for selected collection with fallback to current count
  const collectionHistory = useMemo(() => {
    if (
      selectedCollectionForModal?.history &&
      selectedCollectionForModal.history.length > 0
    ) {
      return selectedCollectionForModal.history;
    }
    const count = selectedCollectionForModal?.itemCount || 0;
    const now = new Date();
    const arr = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      arr.push({
        date: d.toISOString().slice(0, 10),
        label: `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`,
        timestamp: d.getTime(),
        itemCount: count,
        itemsAdded: 0,
        updates: 0,
        deletions: 0
      });
    }
    return arr;
  }, [selectedCollectionForModal]);

  // Robust 30-day summary trend with fallback across all collections
  const overallTrend = useMemo(() => {
    if (summaryTrend && summaryTrend.length > 0) {
      return summaryTrend;
    }
    const now = new Date();
    const arr = [];
    const currentItems = collections
      .filter((c) => c.managed)
      .reduce((sum, c) => sum + (c.itemCount || 0), 0);
    const extCount = collections.filter((c) => c.inExternalCatalog).length;
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      arr.push({
        date: d.toISOString().slice(0, 10),
        label: `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`,
        timestamp: d.getTime(),
        managedCollections: managedCount,
        externalCollections: extCount,
        totalItems: currentItems
      });
    }
    return arr;
  }, [summaryTrend, collections, managedCount]);

  // Filter & sort collections
  const filteredCollections = useMemo(() => {
    return collections
      .filter((c) => {
        // Search filter
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchId = c.id.toLowerCase().includes(q);
          const matchTitle = (c.title || "").toLowerCase().includes(q);
          const matchDesc = (c.description || "").toLowerCase().includes(q);
          const matchThemes = (c.themes || []).some((t) =>
            t.toLowerCase().includes(q)
          );
          const matchProviders = (c.providers || []).some((p) =>
            p.toLowerCase().includes(q)
          );
          const matchAgency = (c.agency || []).some((a) =>
            a.toLowerCase().includes(q)
          );
          const matchSat = (c.satellite || []).some((s) =>
            s.toLowerCase().includes(q)
          );
          const matchSensor = (c.sensor || []).some((s) =>
            s.toLowerCase().includes(q)
          );
          const matchWf = (c.managingWorkflows || []).some((w) =>
            w.name.toLowerCase().includes(q)
          );

          if (
            !matchId &&
            !matchTitle &&
            !matchDesc &&
            !matchThemes &&
            !matchProviders &&
            !matchAgency &&
            !matchSat &&
            !matchSensor &&
            !matchWf
          ) {
            return false;
          }
        }

        // Theme filter
        if (selectedTheme !== "all") {
          if (!c.themes || !c.themes.includes(selectedTheme)) {
            return false;
          }
        }

        // Status filter
        if (selectedStatus === "managed" && !c.managed) return false;
        if (selectedStatus === "external" && c.managed) return false;
        if (
          selectedStatus === "workflows" &&
          (!c.managingWorkflows || c.managingWorkflows.length === 0)
        )
          return false;

        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortBy === "id") {
          cmp = a.id.localeCompare(b.id);
        } else if (sortBy === "title") {
          cmp = (a.title || a.id).localeCompare(b.title || b.id);
        } else if (sortBy === "items") {
          cmp = (a.itemCount || 0) - (b.itemCount || 0);
        } else if (sortBy === "accesses") {
          cmp = (a.accessCount || 0) - (b.accessCount || 0);
        } else if (sortBy === "created") {
          const tA = a.created ? new Date(a.created).getTime() : 0;
          const tB = b.created ? new Date(b.created).getTime() : 0;
          cmp = tA - tB;
        } else if (sortBy === "updated") {
          const tA = a.updated ? new Date(a.updated).getTime() : 0;
          const tB = b.updated ? new Date(b.updated).getTime() : 0;
          cmp = tA - tB;
        }
        return sortAsc ? cmp : -cmp;
      });
  }, [
    collections,
    searchQuery,
    selectedTheme,
    selectedStatus,
    sortBy,
    sortAsc
  ]);

  // If feature is not configured, hide completely
  if (
    !data?.configured ||
    (collections.length === 0 && !data.hasExternalCatalog && !data.hasPgstacDb)
  ) {
    return null;
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-2xs p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-gray-100 pb-3">
        <div className="flex items-center space-x-2.5">
          <div className="p-2 bg-[#004170] rounded-lg text-white">
            <CircleStackIcon className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h3 className="text-sm font-bold text-gray-900">
                STAC Catalog Collections
              </h3>
              {data.hasExternalCatalog && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-100 text-[#004170] border border-blue-200">
                  External Catalog Linked
                </span>
              )}
              {data.hasPgstacDb && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                  pgstac DB Connected
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {data.hasExternalCatalog
                ? `Matching collections from ${data.externalCatalogTitle || data.externalCatalogUrl}`
                : "Overview of datasets, inventory items, and managing Argo workflows"}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {/* Interactive Button for 30-Day Managed Collections Evolution */}
          <button
            type="button"
            onClick={() => setShowOverviewModal(true)}
            className="inline-flex items-center space-x-1.5 text-xs font-semibold px-3 py-1.5 rounded bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 shadow-2xs transition-colors cursor-pointer"
            title="Click to view 30-day collection counts and inventory evolution"
          >
            <ChartBarIcon className="h-4 w-4 text-purple-600" />
            <span>
              {managedCount} / {collections.length} Managed Collections
            </span>
          </button>

          {data.externalCatalogUrl && (
            <a
              href={data.externalCatalogUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center text-xs text-blue-600 hover:text-blue-800 bg-white border border-gray-200 px-2.5 py-1.5 rounded shadow-2xs transition-colors"
              title="Open raw external static STAC catalog JSON"
            >
              <span>Catalog Source</span>
              <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5 ml-1" />
            </a>
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-gray-50/90 p-2.5 rounded-lg border border-gray-200">
        <div className="flex items-center space-x-2 flex-1 min-w-[200px]">
          <div className="relative flex-1">
            <MagnifyingGlassIcon className="h-4 w-4 absolute left-2.5 top-2.5 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search collections, sensors, workflows..."
              className="w-full text-xs pl-8 pr-3 py-1.5 bg-white border border-gray-300 rounded-md text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="flex items-center space-x-2 flex-wrap gap-2 text-xs">
          {availableThemes.length > 0 && (
            <select
              value={selectedTheme}
              onChange={(e) => setSelectedTheme(e.target.value)}
              className="border border-gray-300 rounded-md px-2.5 py-1.5 bg-white text-gray-800 shadow-2xs focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="all">All Themes</option>
              {availableThemes.map((th) => (
                <option key={th} value={th}>
                  Theme: {th}
                </option>
              ))}
            </select>
          )}

          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value as any)}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 bg-white text-gray-800 shadow-2xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="all">All Statuses</option>
            <option value="managed">Managed in pgstac</option>
            <option value="external">External Only</option>
            <option value="workflows">Has Managing Workflow</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 bg-white text-gray-800 shadow-2xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="id">Sort: ID</option>
            <option value="title">Sort: Title</option>
            <option value="items">Sort: Items</option>
            <option value="accesses">Sort: Access Requests</option>
            <option value="created">Sort: Created Date</option>
            <option value="updated">Sort: Updated Date</option>
          </select>

          <button
            type="button"
            onClick={() => setSortAsc(!sortAsc)}
            className="px-2 py-1.5 bg-white border border-gray-300 rounded-md text-gray-600 hover:text-gray-900 shadow-2xs"
            title={sortAsc ? "Sort ascending" : "Sort descending"}
          >
            {sortAsc ? "▲ Asc" : "▼ Desc"}
          </button>
        </div>
      </div>

      {/* Collections Table */}
      <div className="overflow-x-auto max-h-[460px] overflow-y-auto border border-gray-200 rounded-lg">
        {loading ? (
          <div className="p-8 text-center text-xs text-gray-500">
            Loading catalog collections...
          </div>
        ) : filteredCollections.length > 0 ? (
          <table className="min-w-full divide-y divide-gray-200 text-xs">
            <thead className="bg-gray-50 text-gray-600 font-semibold uppercase tracking-wider text-[11px] sticky top-0 z-10">
              <tr>
                <th className="py-2.5 px-3 text-left">Collection / Dataset</th>
                <th className="py-2.5 px-3 text-left">
                  Attributes &amp; Sensors
                </th>
                <th className="py-2.5 px-3 text-right">Items</th>
                <th className="py-2.5 px-3 text-right">Accesses</th>
                <th className="py-2.5 px-3 text-left">Timestamps</th>
                <th className="py-2.5 px-3 text-left">Managing Workflows</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {filteredCollections.map((c) => {
                const hasWorkflows =
                  c.managingWorkflows && c.managingWorkflows.length > 0;

                return (
                  <tr
                    key={c.id}
                    className={`transition-colors ${
                      c.managed
                        ? "hover:bg-purple-50/40 cursor-pointer"
                        : "hover:bg-gray-50"
                    }`}
                    onClick={() => {
                      if (c.managed) setSelectedCollectionForModal(c);
                    }}
                  >
                    {/* 1. Collection ID & Title */}
                    <td className="py-2.5 px-3 align-top">
                      <div className="flex items-center space-x-1.5 flex-wrap gap-1">
                        <span
                          className={`font-mono font-bold block ${
                            c.managed
                              ? "text-purple-900 hover:underline"
                              : "text-gray-900"
                          }`}
                          title={c.id}
                        >
                          {c.id}
                        </span>
                        {c.managed && (
                          <span
                            className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200"
                            title="Managed in local pgstac database - Click row to view 30-day timeline"
                          >
                            <CheckCircleIcon className="h-3 w-3 mr-0.5 text-emerald-600" />
                            Managed
                          </span>
                        )}
                        {c.inExternalCatalog && (
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
                            <GlobeAltIcon className="h-3 w-3 mr-0.5 text-blue-500" />
                            External
                          </span>
                        )}
                      </div>

                      {c.title && c.title !== c.id && (
                        <p
                          className="text-gray-600 font-sans text-xs mt-0.5 truncate max-w-xs"
                          title={c.title}
                        >
                          {c.title}
                        </p>
                      )}
                      {c.subtitle && (
                        <p
                          className="text-[11px] text-gray-400 font-sans truncate max-w-xs"
                          title={c.subtitle}
                        >
                          {c.subtitle}
                        </p>
                      )}
                    </td>

                    {/* 2. Attributes, Themes, Agency & Sensors */}
                    <td className="py-2.5 px-3 align-top max-w-[240px]">
                      <div className="flex flex-wrap gap-1">
                        {c.themes?.map((th) => (
                          <span
                            key={th}
                            className="px-1.5 py-0.5 rounded text-[10px] bg-purple-50 text-purple-700 border border-purple-200 font-medium"
                          >
                            {th}
                          </span>
                        ))}
                        {c.agency?.map((ag) => (
                          <span
                            key={ag}
                            className="px-1.5 py-0.5 rounded text-[10px] bg-blue-50 text-blue-700 border border-blue-200 font-medium"
                          >
                            {ag}
                          </span>
                        ))}
                        {c.satellite?.map((sat) => (
                          <span
                            key={sat}
                            className="px-1.5 py-0.5 rounded text-[10px] bg-cyan-50 text-cyan-700 border border-cyan-200 font-mono"
                          >
                            {sat}
                          </span>
                        ))}
                        {c.sensor?.map((sen) => (
                          <span
                            key={sen}
                            className="px-1.5 py-0.5 rounded text-[10px] bg-amber-50 text-amber-700 border border-amber-200 font-mono"
                          >
                            {sen}
                          </span>
                        ))}
                        {c.providers?.map((pr) => (
                          <span
                            key={pr}
                            className="px-1.5 py-0.5 rounded text-[10px] bg-gray-100 text-gray-600"
                          >
                            {pr}
                          </span>
                        ))}
                      </div>
                    </td>

                    {/* 3. Items */}
                    <td className="py-2.5 px-3 align-top text-right font-mono font-bold text-gray-800">
                      {c.itemCount !== undefined && c.itemCount !== null ? (
                        <span>{c.itemCount.toLocaleString()}</span>
                      ) : (
                        <span className="text-gray-400 font-normal">N/A</span>
                      )}
                    </td>

                    {/* 4. Access Requests */}
                    <td className="py-2.5 px-3 align-top text-right font-mono">
                      {c.accessCount > 0 ? (
                        <span className="font-bold text-[#004170]">
                          {c.accessCount.toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-gray-400">0</span>
                      )}
                    </td>

                    {/* 5. Timestamps */}
                    <td className="py-2.5 px-3 align-top text-gray-500 font-mono text-[11px]">
                      {c.updated ? (
                        <div>
                          <span className="text-gray-700 font-sans block">
                            Updated:
                          </span>
                          <span>
                            {new Date(c.updated).toLocaleDateString([], {
                              year: "numeric",
                              month: "short",
                              day: "numeric"
                            })}
                          </span>
                        </div>
                      ) : c.created ? (
                        <div>
                          <span className="text-gray-700 font-sans block">
                            Created:
                          </span>
                          <span>
                            {new Date(c.created).toLocaleDateString([], {
                              year: "numeric",
                              month: "short",
                              day: "numeric"
                            })}
                          </span>
                        </div>
                      ) : (
                        <span className="text-gray-400 font-sans">
                          No dates
                        </span>
                      )}
                    </td>

                    {/* 6. Managing Workflows */}
                    <td
                      className="py-2.5 px-3 align-top"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {hasWorkflows ? (
                        <div className="space-y-1.5">
                          {c.managingWorkflows?.map((wf, wIdx) => {
                            const isSucc = wf.phase === "Succeeded";
                            const isRun = wf.phase === "Running";
                            const wfFile =
                              wf.workflowFile ||
                              wf.templateName ||
                              wf.name.replace(/-[a-z0-9]{4,6}$/, "") + ".yaml";

                            return (
                              <div
                                key={wIdx}
                                className="flex items-center space-x-1.5 flex-wrap bg-gray-50 border border-gray-200 p-1 rounded text-[10px] font-mono text-gray-800"
                              >
                                <CommandLineIcon className="h-3 w-3 text-gray-400 flex-shrink-0" />
                                <span
                                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                                    isSucc
                                      ? "bg-emerald-500"
                                      : isRun
                                        ? "bg-blue-500 animate-pulse"
                                        : "bg-gray-400"
                                  }`}
                                  title={`Status: ${wf.phase}`}
                                />
                                {/* Deep Link to Execution in GitArgo (Parent window or new tab) */}
                                <a
                                  href={`${workspaceUrl}/executions/${wf.name}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) =>
                                    navigateTopOrTab(
                                      e,
                                      `${workspaceUrl}/executions/${wf.name}`
                                    )
                                  }
                                  className="font-semibold truncate max-w-[120px] text-blue-700 hover:underline cursor-pointer"
                                  title={`View execution: ${wf.name} (${wf.phase}) by ${wf.user}`}
                                >
                                  {wf.name}
                                </a>

                                {/* Link to Edit Workflow in GitArgo Editor (Parent window or new tab) */}
                                <a
                                  href={`${workspaceUrl}/edit/${wfFile}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) =>
                                    navigateTopOrTab(
                                      e,
                                      `${workspaceUrl}/edit/${wfFile}`
                                    )
                                  }
                                  className="inline-flex items-center text-[10px] text-gray-600 hover:text-blue-700 bg-white border border-gray-300 px-1 py-0.2 rounded shadow-2xs transition-colors ml-1 cursor-pointer"
                                  title={`Open ${wfFile} in GitArgo editor`}
                                >
                                  <PencilSquareIcon className="h-3 w-3 mr-0.5 text-gray-400" />
                                  <span>Edit</span>
                                </a>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-gray-400 font-sans">None</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="p-8 text-center text-xs text-gray-500">
            No collections matching your search or filters.
          </div>
        )}
      </div>

      {/* MODAL 1: Single Managed Collection 30-Day Evolution */}
      {selectedCollectionForModal && (
        <Modal
          title={`${selectedCollectionForModal.id} — 30-Day Evolution & Inventory`}
          onHide={() => setSelectedCollectionForModal(null)}
        >
          <div className="p-5 max-h-[80vh] overflow-y-auto space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
              <div>
                <h4 className="text-sm font-bold text-gray-900">
                  {selectedCollectionForModal.title ||
                    selectedCollectionForModal.id}
                </h4>
                {selectedCollectionForModal.subtitle && (
                  <p className="text-xs text-gray-500">
                    {selectedCollectionForModal.subtitle}
                  </p>
                )}
              </div>
              <div className="flex items-center space-x-2">
                <span className="px-2 py-0.5 rounded text-xs font-bold bg-emerald-100 text-emerald-800">
                  {selectedCollectionForModal.itemCount?.toLocaleString() || 0}{" "}
                  Total Items
                </span>
                <span className="px-2 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-800">
                  {selectedCollectionForModal.accessCount.toLocaleString()}{" "}
                  Telemetry Requests
                </span>
              </div>
            </div>

            {/* 30-Day Inventory Chart */}
            <div className="bg-gray-50 p-4 border border-gray-200 rounded-lg">
              <h5 className="text-xs font-semibold text-gray-700 uppercase mb-3">
                30-Day Inventory Growth &amp; Mutations (PostgreSQL &amp; Cold
                Storage)
              </h5>
              <div className="h-60 w-full min-h-[240px]">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart
                    data={collectionHistory}
                    margin={{ top: 10, right: 30, left: 10, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11 }}
                      width={40}
                    />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar
                      dataKey="itemCount"
                      name="Item Inventory"
                      fill="#004170"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="itemsAdded"
                      name="Items Added (POST)"
                      fill="#10b981"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="updates"
                      name="Updates (PUT/PATCH)"
                      fill="#f59e0b"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="deletions"
                      name="Deletions (DELETE)"
                      fill="#e11d48"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 30-Day Breakdown Table */}
            <div className="space-y-2">
              <h5 className="text-xs font-semibold text-gray-700 uppercase">
                Daily Partition Breakdown
              </h5>
              <div className="overflow-x-auto max-h-52 overflow-y-auto border border-gray-200 rounded">
                <table className="min-w-full text-xs">
                  <thead className="bg-gray-50 text-[11px] text-gray-500 border-b border-gray-200 sticky top-0">
                    <tr>
                      <th className="py-1.5 px-3 text-left">
                        Date / Partition
                      </th>
                      <th className="py-1.5 px-3 text-right">Items Count</th>
                      <th className="py-1.5 px-3 text-right text-emerald-700">
                        Added
                      </th>
                      <th className="py-1.5 px-3 text-right text-amber-700">
                        Updated
                      </th>
                      <th className="py-1.5 px-3 text-right text-rose-700">
                        Deleted
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 font-mono">
                    {collectionHistory.map((h, idx) => (
                      <tr key={idx} className="hover:bg-gray-50">
                        <td className="py-1 px-3 text-gray-800 font-sans">
                          {h.date} ({h.label})
                        </td>
                        <td className="py-1 px-3 text-right font-bold text-gray-900">
                          {h.itemCount.toLocaleString()}
                        </td>
                        <td className="py-1 px-3 text-right text-emerald-700">
                          {h.itemsAdded > 0 ? `+${h.itemsAdded}` : "0"}
                        </td>
                        <td className="py-1 px-3 text-right text-amber-700">
                          {h.updates}
                        </td>
                        <td className="py-1 px-3 text-right text-rose-700">
                          {h.deletions > 0 ? `-${h.deletions}` : "0"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL 2: Total Managed Collections Over Time */}
      {showOverviewModal && (
        <Modal
          title="Managed & External Collections Evolution (30 Days)"
          onHide={() => setShowOverviewModal(false)}
        >
          <div className="p-5 max-h-[80vh] overflow-y-auto space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 bg-purple-50 border border-purple-200 rounded-md">
                <span className="text-xs text-purple-700 font-semibold block">
                  Managed Collections
                </span>
                <p className="text-2xl font-bold text-purple-900 mt-1">
                  {managedCount} Collections
                </p>
              </div>
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-md">
                <span className="text-xs text-blue-700 font-semibold block">
                  External Catalog Collections
                </span>
                <p className="text-2xl font-bold text-blue-900 mt-1">
                  {collections.filter((c) => c.inExternalCatalog).length}{" "}
                  Collections
                </p>
              </div>
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md">
                <span className="text-xs text-emerald-700 font-semibold block">
                  Total Items Managed
                </span>
                <p className="text-2xl font-bold text-emerald-900 mt-1">
                  {collections
                    .filter((c) => c.managed)
                    .reduce((sum, c) => sum + (c.itemCount || 0), 0)
                    .toLocaleString()}{" "}
                  Items
                </p>
              </div>
            </div>

            {/* Metric Switcher Toolbar */}
            <div className="flex items-center space-x-2 border-b border-gray-100 pb-2">
              <button
                type="button"
                onClick={() => setOverviewMetric("collections")}
                className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  overviewMetric === "collections"
                    ? "bg-[#004170] text-white shadow-2xs"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                Collections Count (Managed &amp; External)
              </button>
              <button
                type="button"
                onClick={() => setOverviewMetric("items")}
                className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  overviewMetric === "items"
                    ? "bg-[#004170] text-white shadow-2xs"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                Total Item Inventory (30 Days)
              </button>
            </div>

            {/* 30-Day Collections Chart */}
            <div className="bg-gray-50 p-4 border border-gray-200 rounded-lg">
              <h5 className="text-xs font-semibold text-gray-700 uppercase mb-3">
                {overviewMetric === "collections"
                  ? "30-Day Collections Count Timeline"
                  : "30-Day Total Item Inventory Growth"}
              </h5>
              <div className="h-60 w-full min-h-[240px]">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart
                    data={overallTrend}
                    margin={{ top: 10, right: 30, left: 10, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11 }}
                      width={40}
                    />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {overviewMetric === "collections" ? (
                      <>
                        <Bar
                          dataKey="managedCollections"
                          name="Managed Collections"
                          fill="#7c3aed"
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="externalCollections"
                          name="External Collections"
                          fill="#0284c7"
                          radius={[4, 4, 0, 0]}
                        />
                      </>
                    ) : (
                      <Bar
                        dataKey="totalItems"
                        name="Total Items Across Managed Collections"
                        fill="#004170"
                        radius={[4, 4, 0, 0]}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Summary Trend Table */}
            <div className="space-y-2">
              <h5 className="text-xs font-semibold text-gray-700 uppercase">
                Daily Partition Timeline
              </h5>
              <div className="overflow-x-auto max-h-52 overflow-y-auto border border-gray-200 rounded">
                <table className="min-w-full text-xs">
                  <thead className="bg-gray-50 text-[11px] text-gray-500 border-b border-gray-200 sticky top-0">
                    <tr>
                      <th className="py-1.5 px-3 text-left">
                        Date / Partition
                      </th>
                      <th className="py-1.5 px-3 text-right">
                        Managed Collections
                      </th>
                      <th className="py-1.5 px-3 text-right">
                        External Collections
                      </th>
                      <th className="py-1.5 px-3 text-right font-bold">
                        Total Items
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 font-mono">
                    {overallTrend.map((st, idx) => (
                      <tr key={idx} className="hover:bg-gray-50">
                        <td className="py-1 px-3 text-gray-800 font-sans">
                          {st.date} ({st.label})
                        </td>
                        <td className="py-1 px-3 text-right text-purple-700 font-bold">
                          {st.managedCollections}
                        </td>
                        <td className="py-1 px-3 text-right text-blue-700">
                          {st.externalCollections}
                        </td>
                        <td className="py-1 px-3 text-right font-bold text-gray-900">
                          {st.totalItems.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default CatalogCollectionsTable;
