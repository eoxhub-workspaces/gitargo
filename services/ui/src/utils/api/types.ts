export interface WorkflowFile {
  id: string;
  name: string;
  type: string;
  path: string;
  mode: string;
  content?: string;
}

export interface CommitHistory {
  id: string;
  short_id: string;
  title: string;
  author_name: string;
  author_email: string;
  authored_date: string;
  committer_name: string;
  committer_email: string;
  committed_date: string;
  message: string;
  stats?: {
    additions?: number;
    deletions?: number;
    total?: number;
  };
}

export interface IngressConfig {
  domain: string;
  ingressClassName: string;
  dnsTarget: string;
  certIssuer: string;
  tlsEnabled: boolean;
  middlewareEnabled: boolean;
  middlewareName: string;
  middlewareAnnotationKey: string;
  middlewareAnnotationValueTemplate: string;
  pathType: string;
  extraAnnotations?: Record<string, string>;
}

export interface KubespawnerOverride {
  mem_guarantee?: string;
  mem_limit?: string;
  cpu_guarantee?: number | string;
  cpu_limit?: number | string;
  extra_resource_limits?: Record<string, string>;
  extra_resource_requests?: Record<string, string>;
  node_selector?: Record<string, string>;
  node_affinity_required?: any[];
  affinity?: any;
  tolerations?: any[];
  allowed_groups?: string[];
}

export interface JupyterHubProfile {
  display_name?: string;
  label?: string;
  kubespawner_override?: KubespawnerOverride;
  resources?: any;
  tolerations?: any[];
  nodeSelector?: Record<string, string>;
  node_affinity_required?: any[];
  affinity?: any;
  allowed_groups?: string[];
}

export interface AppConfig {
  version?: string;
  username?: string;
  multiTenantMode?: boolean;
  enableWorkflows?: boolean;
  enableOgcPackages?: boolean;
  enableApplications?: boolean;
  enableOperations?: boolean;
  enableAnalytics?: boolean;
  features?: {
    workflows?: boolean;
    ogcPackages?: boolean;
    applications?: boolean;
    operations?: boolean;
    analytics?: boolean;
  };
  profiles: Record<string, JupyterHubProfile>;
  ephemeralVolume: {
    name: string;
    storage: string;
    storageClassName: string;
    mountPath: string;
  };
  defaults: {
    namespace: string;
    serviceAccount: string;
  };
  allowPublishing?: boolean;
  allowPublicIngress?: boolean;
  ingress?: any;
  logViewerUrl?: string;
}

export interface OperationMetricItem {
  timestamp: number;
  timestamp_iso: string;
  namespace: string;
  pod: string;
  container: string;
  status: string;
  uptime_seconds: number;
  restart_count: number;
  error_count: number;
  is_failing?: boolean;
  is_crashloop?: boolean;
  last_restart_time?: string | null;
  cpu_usage_cores: number;
  memory_usage_bytes: number;
  vulnerabilities_critical: number;
  vulnerabilities_high: number;
  vulnerabilities_medium: number;
  vulnerabilities_low: number;
  image_version?: string;
  is_ready?: boolean;
  avg_response_time_ms?: number;
  egress_bytes?: number;
  jupyter_user?: string | null;
  cpu_request?: string | null;
  cpu_limit?: string | null;
  memory_request?: string | null;
  memory_limit?: string | null;
  gpu_limit?: string | null;
  details_json?: string;
}

export interface CertificateHealthItem {
  name: string;
  subject: string;
  issuer: string;
  validTo: string;
  daysRemaining: number;
  isExpiringSoon: boolean;
  isExpired: boolean;
}

export interface ResourceSpikeItem {
  resource: string;
  current: number;
  baseline: number;
  ratio: number;
  message: string;
}

export interface OperationsDailyHistoryItem {
  date: string;
  label: string;
  timestamp?: number;
  activePods: number;
  errorCount: number;
  totalLogErrors?: number;
  restartCount: number;
  cpuCores: number;
  memoryMb: number;
  avgResponseTimeMs?: number;
  unreadyContainers?: number;
  podImages?: Record<string, string>;
  totalEgressBytes?: number;
  networkEgressBytes?: number;
  podEgress?: Record<string, number>;
  vulnerabilities: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  source?: string;
}

export interface OperationsTelemetryResponse {
  summary: {
    totalPods: number;
    runningPods: number;
    failingPods?: number;
    crashLoopingPods?: number;
    totalRestarts: number;
    totalErrors: number;
    vulnerabilities: {
      critical: number;
      high: number;
      medium: number;
      low: number;
    };
    cpuUsageCores: number;
    memoryUsageBytes: number;
  };
  items: OperationMetricItem[];
  certificates?: CertificateHealthItem[];
  resourceSpikes?: ResourceSpikeItem[];
  trends?: {
    hourlyLogErrors?: {
      points: Array<{
        time: string;
        timestamp: number;
        [podName: string]: any;
      }>;
      pods: string[];
    };
    latencyTrend?: {
      points: Array<{
        time: string;
        timestamp: number;
        avgLatency?: number;
        [serviceName: string]: any;
      }>;
      services: string[];
    };
    egressTrend?: {
      points: Array<{
        time: string;
        timestamp: number;
        totalEgressBytes?: number;
        [workload: string]: any;
      }>;
      workloads: string[];
    };
    dailyHistory?: OperationsDailyHistoryItem[];
    dailyLogErrors?: {
      points: Array<{
        time: string;
        date?: string;
        timestamp: number;
        totalErrors: number;
        [pod: string]: any;
      }>;
      pods: string[];
    };
    dailyLatency?: {
      points: Array<{
        time: string;
        date?: string;
        timestamp: number;
        avgLatency: number;
        [service: string]: any;
      }>;
      services: string[];
    };
    dailyEgress?: {
      points: Array<{
        time: string;
        date?: string;
        timestamp: number;
        totalEgressBytes: number;
        [workload: string]: any;
      }>;
      workloads: string[];
    };
    jupyterSessions?: {
      points: Array<{
        time: string;
        date: string;
        timestamp: number;
        sessions: number;
        cpuLimit: number;
        memLimitGb: number;
        cpuUsage?: number;
        memUsageGb?: number;
        gpus: number;
        usersCount: number;
      }>;
    };
  };
  workflows?: {
    total: number;
    running: number;
    succeeded: number;
    failed: number;
    totalCpuDurationSeconds: number;
    totalMemoryDurationBytes: number;
    hourlyTrend?: Array<{
      time: string;
      timestamp: number;
      total: number;
      succeeded: number;
      running: number;
      failed: number;
      cpuDurationSeconds: number;
      memoryDurationBytes: number;
    }>;
    dailyTrend?: Array<{
      time: string;
      date: string;
      timestamp: number;
      total: number;
      succeeded: number;
      running: number;
      failed: number;
      cpuDurationSeconds: number;
      memoryDurationBytes: number;
    }>;
    items: Array<{
      name: string;
      user: string;
      phase: string;
      progress: string;
      startedAt?: string;
      finishedAt?: string;
      durationSeconds: number;
      cpuDurationSeconds: number;
      memoryDurationBytes: number;
    }>;
  };
  coldStorage?: {
    enabled: boolean;
    bucket: string | null;
  };
  timestamp: string;
}

export interface CatalogCollectionItem {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  code?: string;
  themes?: string[];
  providers?: string[];
  agency?: string[];
  satellite?: string[];
  sensor?: string[];
  tags?: string[];
  href?: string;
  created?: string | null;
  updated?: string | null;
  itemCount?: number;
  managed: boolean;
  inExternalCatalog: boolean;
  accessCount: number;
  managingWorkflows?: Array<{
    name: string;
    phase: string;
    user: string;
    startedAt?: string | null;
    templateName?: string | null;
    workflowFile?: string | null;
  }>;
  history?: Array<{
    date: string;
    label: string;
    timestamp?: number;
    itemCount: number;
    itemsAdded: number;
    updates: number;
    deletions: number;
  }>;
}

export interface CatalogCollectionsResponse {
  configured: boolean;
  hasExternalCatalog: boolean;
  externalCatalogUrl?: string | null;
  externalCatalogTitle?: string | null;
  hasPgstacDb: boolean;
  collections: CatalogCollectionItem[];
  summaryTrend?: Array<{
    date: string;
    label: string;
    timestamp?: number;
    managedCollections: number;
    externalCollections: number;
    totalItems: number;
  }>;
}

export interface OperationsReportResponse {
  markdown: string;
  html?: string;
  metadata: {
    quarter: string;
    generatedAt: string;
    namespace: string;
    healthStatus: string;
    availabilityPercent: string;
    totalPods: number;
    failingPodsCount: number;
    expiringCertsCount: number;
    criticalVulnsCount: number;
  };
}

export interface AnalyticsReportResponse {
  markdown: string;
  html?: string;
  metadata: {
    quarter: string;
    generatedAt: string;
    namespace: string;
    totalRequests: number;
    activeApps: number;
    stacSearches: number;
    stacCollectionItems?: number;
    stacSingleItem?: number;
    stacCollectionMetadata?: number;
    stacCollectionsList?: number;
    stacMutations: number;
  };
}

export interface ClearColdStorageResponse {
  success: boolean;
  coldStorageConfigured?: boolean;
  reason?: string;
  deletedCount: number;
  rearchived: boolean;
  rearchiveResult?: any;
}

export interface StacAccessStats {
  overview: {
    totalRequests: number;
    avgReqPerMin: number;
    uniqueClients: number;
    searchRequests: number;
    clientErrors4xx: number;
    serverErrors5xx: number;
  };
  timeseries: Array<{
    time: string;
    timestamp: number;
    search: number;
    collectionItems: number;
    singleItem: number;
    collectionMetadata: number;
    collectionsList: number;
    other: number;
    status2xx: number;
    status3xx: number;
    status4xx: number;
    status5xx: number;
  }>;
  topCollections: Array<{
    collection: string;
    requests: number;
    count?: number;
  }>;
  topClients: Array<{ client: string; requests: number }>;
  httpMethods: Array<{ method: string; count: number }>;
  topPaths: Array<{ method: string; path: string; requests: number }>;
  errors: Array<{
    status: number;
    method: string;
    path: string;
    requests: number;
  }>;
}

export interface AnalyticsMetricItem {
  timestamp: number;
  timestamp_iso: string;
  namespace: string;
  app_type: string;
  endpoint: string;
  method: string;
  status_code: number;
  request_count: number;
  event_category: string;
  event_action: string;
  event_name: string;
  details_json: string;
}

export interface AnalyticsDailyHistoryItem {
  date: string;
  label: string;
  timestamp?: number;
  totalRequests: number;
  byAppType?: Record<string, number>;
  stac?: {
    searches: number;
    creates?: number;
    updates?: number;
    deletes?: number;
    totalMutations?: number;
    collectionItems?: number;
    singleItem?: number;
    collectionMetadata?: number;
    collectionsList?: number;
    collections?: Record<string, number>;
  };
  titiler?: {
    renders: number;
    layers: Record<string, number>;
  };
  tipg?: {
    queries: number;
    collections: Record<string, number>;
  };
  source?: string;
}

export interface AnalyticsTelemetryResponse {
  summary: {
    totalRequests: number;
    activeApps: number;
    byAppType: Record<
      string,
      {
        app_type: string;
        total_requests: number;
        endpoints: Record<string, number>;
      }
    >;
  };
  items: AnalyticsMetricItem[];
  deployedServices?: {
    stac: boolean;
    titiler: boolean;
    tipg: boolean;
    matomo: boolean;
    matomoSegment?: string;
    workspaceUi: boolean;
    fileBrowser?: boolean;
    eoapi: boolean;
  };
  trends?: {
    dailyHistory: AnalyticsDailyHistoryItem[];
    stacMutations?: {
      points: Array<{
        time: string;
        timestamp: number;
        searches: number;
        creates: number;
        updates: number;
        deletes: number;
        totalMutations: number;
      }>;
    };
    topCollections: Array<{ collection: string; count: number }>;
    fileBrowser?: {
      totalPresigned: number;
      points: Array<{
        time: string;
        date: string;
        timestamp: number;
        downloads: number;
        uniqueFiles: number;
      }>;
      topFiles: Array<{ key: string; count: number }>;
    };
    matomo?: {
      totalVisits: number;
      totalPageviews: number;
      totalEvents: number;
      totalUniqueVisitors: number;
      points: Array<{
        time: string;
        date: string;
        timestamp: number;
        visits: number;
        pageviews: number;
        uniqueVisitors: number;
        events: number;
      }>;
      hourly?: Array<{
        hour: number;
        time: string;
        visits: number;
        pageviews: number;
        uniqueVisitors: number;
        events?: number;
      }>;
      topPages: Array<{ url: string; hits: number }>;
      topEvents: Array<{ category: string; count: number }>;
    };
    stacAnalytics?: StacAccessStats;
    titilerAnalytics?: {
      overview: {
        totalRenders: number;
        avgReqPerMin: number;
        activeLayers: number;
      };
      timeseries: Array<{ time: string; timestamp: number; renders: number }>;
      topLayers: Array<{ layer: string; count: number }>;
    };
    tipgAnalytics?: {
      overview: {
        totalQueries: number;
        avgReqPerMin: number;
        activeCollections: number;
      };
      timeseries: Array<{ time: string; timestamp: number; queries: number }>;
      topCollections: Array<{ collection: string; count: number }>;
    };
  };
  coldStorage?: {
    enabled: boolean;
    bucket: string | null;
  };
  timestamp: string;
}

export interface WorkflowExecution {
  metadata: {
    name: string;
    namespace: string;
    creationTimestamp: string;
    labels?: Record<string, string>;
  };
  status?: {
    phase: string;
    message?: string;
    conditions?: any[];
    startedAt: string;
    finishedAt?: string;
    nodes?: Record<string, any>;
    resourcesDuration?: Record<string, number>;
  };
  spec: any;
}

export interface WorkflowExecutionMetrics {
  available: boolean;
  peakMemoryBytes: number;
  peakCpuCores: number;
  cpuRequestsCores: number;
  cpuLimitsCores: number;
  memoryRequestsBytes: number;
  memoryLimitsBytes: number;
  durationSec: number;
}

export interface Application {
  name: string;
  files: string[];
  folder?: string;
  component?: string;
  deployment?: string;
  service?: string;
  ingress?: string;
}

export interface ApplicationYamls {
  deployment: string;
  service: string;
  ingress?: string;
}

export interface VulnerabilityDetails {
  id: string;
  title?: string;
  severity: string;
  pkg: string;
  installedVersion: string;
  fixedVersion?: string | null;
  link?: string | null;
  isKev?: boolean;
  epssScore?: number | null;
  epssPercentage?: string | null;
  isFixable?: boolean;
  actionRequired?: boolean;
  actionReason?: string;
}

export interface VulnerabilitySummary {
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  unknownCount?: number;
  totalCount?: number;
  actionRequiredCount?: number;
  kevCount?: number;
  highEpssCount?: number;
  fixableCount?: number;
}

export interface ContainerVulnerabilityReport {
  container: string;
  summary: VulnerabilitySummary;
  topVulnerabilities?: VulnerabilityDetails[];
}

export interface ApplicationStatus {
  status: string;
  deployed?: boolean;
  deployment?: {
    replicas?: number;
    readyReplicas?: number;
    conditions?: any[];
  };
  ingress?: {
    ready: boolean;
  };
  vulnerabilities?: ContainerVulnerabilityReport[] | null;
  namespaceWarning?: {
    configured: string;
    expected: string;
    message: string;
  } | null;
  pods: {
    name: string;
    status: string;
    phase?: string;
    ready: boolean;
    restarts: number;
    age: string;
    containerStatus?: any[];
    lastWarning?: string;
  }[];
}

export interface PackageFile {
  id: string;
  name: string;
  type: string;
  path: string;
  mode: string;
}

export interface CwlSubmissionPayload {
  cwlUrl?: string;
  cwlContent?: string;
  processId?: string;
  parameters?: Record<string, any>;
  inputTypes?: Record<string, string>;
  inlineFiles?: Record<string, string>;
  name?: string;
  packageId?: string;
}

export interface WorkspaceFileItem {
  name: string;
  isDirectory: boolean;
  size: number;
  mtime: string | null;
}

export interface WorkspaceFilesResponse {
  files: WorkspaceFileItem[];
  exists: boolean;
  currentPath: string;
}

export interface GetLogsOptions {
  type?: "pod" | "workflow" | "overview";
  query?: string;
  startTime?: string;
  endTime?: string;
  workflow?: string;
}
