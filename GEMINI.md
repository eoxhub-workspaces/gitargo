# Project Gemini Instructions

This file contains instructions and context for Gemini CLI agents working on the `gitargo` project.

## Project Overview
`gitargo` is a web-based UI for managing Argo workflows, featuring a React-based frontend and a Python/Django backend (based on the presence of `static` and `zappa_settings.json` in `.gitignore`).

## Technology Stack
- **Frontend:** React (TypeScript), Tailwind CSS, Vite.
- **Backend:** Node.js (Express), `@kubernetes/client-node`.

## Development Standards
- Follow existing patterns in `services/ui/src/components`.
- Use TypeScript for all new frontend code.
- Adhere to ESLint and Prettier configurations.

## Configuration (Environment Variables)
### Backend (`services/api/.env`)
- `MULTI_TENANT_MODE`: Set to `true` to isolate GitLab workflow storage under user folders (`workflows/<username>/`) and restrict execution visibility to the creating user.
- `GITLAB_PACKAGES_PATH`: Subfolder in GitLab for saving CWL Application Packages (default `packages`).
- `JUPYTERHUB_PVC_NAME`: Name of the shared PersistentVolumeClaim (default `jupyterhub-home`) mounted into executions with `subPath: <username>`.
- `JUPYTER_PVC_MOUNT_PATH`: Mount point on the Gitargo API pod for workspace file browsing (default `/shared-workspace`).
- `ARGO_PROFILES`: JSON string defining resource profiles in JupyterHub `kubespawner_override` format. Supports `node_selector` or `node_affinity_required` (which maps to Kubernetes `affinity.nodeAffinity.requiredDuringSchedulingIgnoredDuringExecution.nodeSelectorTerms`).
  ```json
  {
    "mem_2": {
      "display_name": "2 GB RAM, 1 CPUs",
      "kubespawner_override": {
        "mem_guarantee": "1.8G",
        "mem_limit": "2G",
        "cpu_guarantee": 0.5,
        "cpu_limit": 1.0,
        "node_affinity_required": [
          {
            "matchExpressions": [
              {
                "key": "cce.cloud.com/cce-nodepool",
                "operator": "In",
                "values": ["worker", "user"]
              }
            ]
          }
        ],
        "allowed_groups": ["/hub-test-ws1", "/hub-test-ws2", "/hub-test-ws5"],
        "tolerations": [
          { "key": "hub.jupyter.org/dedicated", "operator": "Equal", "value": "user", "effect": "NoSchedule" },
          { "key": "hub.jupyter.org_dedicated", "operator": "Equal", "value": "user", "effect": "NoSchedule" }
        ]
      }
    },
    "gpu": {
      "display_name": "12 GB RAM, 3 CPUs, 1 GPU",
      "kubespawner_override": {
        "mem_guarantee": "10.8G",
        "mem_limit": "12G",
        "cpu_guarantee": 1.5,
        "cpu_limit": 3,
        "extra_resource_limits": { "nvidia.com/gpu": "1" },
        "node_selector": { "cce.cloud.com/cce-nodepool": "userg" },
        "tolerations": [ { "key": "hub.jupyter.org/dedicated", "operator": "Equal", "value": "user", "effect": "NoSchedule" } ],
        "allowed_groups": ["/hub-test-ws3"]
      }
    }
  }
  ```
- `ARGO_NAMESPACE`: Default namespace for workflows.
- `ARGO_SERVICE_ACCOUNT`: Default service account.
- `ENABLE_OPERATIONS`: Set to `true` to enable the Operations Dashboard (pod errors, uptime, vulnerabilities).
- `ENABLE_ANALYTICS`: Set to `true` to enable the Analytics Dashboard (eoAPI STAC/TiTiler/TiPg and SPA Matomo events).
- `OPERATIONS_ALLOWED_SUBGROUP` / `OPERATIONS_ALLOWED_SUBGROUPS`: Comma-separated list of Keycloak subgroups authorized to access the Operations Dashboard (default `admin`, e.g. `admin` or `admin,operator`).
- `ANALYTICS_ALLOWED_SUBGROUP` / `ANALYTICS_ALLOWED_SUBGROUPS`: Comma-separated list of Keycloak subgroups authorized to access the Analytics Dashboard (default `admin`, e.g. `admin` or `admin,analyst`).
- `DASHBOARD_ALLOWED_SUBGROUP` / `DASHBOARD_ALLOWED_SUBGROUPS`: Global fallback for both dashboards (default `admin`).
- `S3_BUCKET` / `BUCKET_NAME` / `AWS_S3_BUCKET`: Existing standard S3 bucket environment variables reused automatically for cold Parquet archiving. If no bucket is configured, hot telemetry continues to function fully, while cold Parquet archiving is gracefully disabled.
- `AWS_ENDPOINT_URL` / `S3_ENDPOINT`: S3 endpoint URL.
- `AWS_ACCESS_KEY_ID` / `S3_ACCESS_KEY` & `AWS_SECRET_ACCESS_KEY` / `S3_SECRET_KEY`: Credentials for S3 storage.
- `TELEMETRY_CRON_SCHEDULE`: Cron pattern for telemetry archiving (default `0 2 * * *`).
- `TELEMETRY_BACKFILL_DAYS`: Number of days in the past to inspect and backfill missing Parquet files (default `30`).
- `MATOMO_URL` / `MATOMO_TOKEN_AUTH` / `MATOMO_SITE_ID`: Configuration for Matomo SPA reporting API.
- `MATOMO_SEGMENT`: Optional URL-encoded segment string (e.g. `pageUrl=@workspace.hub-test-ws1` or `actionUrl=@hub-test-ws1`) to filter Matomo analytics queries to a specific workspace or domain.

## Features
### Operations & Analytics Dashboards
- **Operations Dashboard:** Actionable operational observability combining hot telemetry (Prometheus & Loki) with pod error rates, crash status, uptime tracking, Trivy security vulnerabilities, and JupyterLab user sessions monitoring (active worker pods, allocated CPU/RAM/GPU limits, container images, and session runtimes).
- **Analytics Dashboard:** Workspace/namespace application usage tracking with pluggable extractors for the eoAPI Geospatial Suite (STAC collection access, searches & CRUD mutations, TiTiler raster layer rendering, TiPg vector feature queries), S3 File Browser public downloads (workspace-ui presigned URLs), and SPA Matomo events. Automatically isolates and groups suite services with collapsible idle states while rendering inactive/undeployed services cleanly.
- **Cold Parquet Storage:** Resilient internal CRON archiver generating Hive-partitioned (`year=YYYY/month=MM/day=DD`) Parquet files in S3, fully compatible with Grafana's Parquet datasource and supporting automatic 30-day backfilling.

### OGC Application Packages (CWL)
Users can load remote CWL application package definitions (e.g. from GitHub), configure input parameters, and execute them on Kubernetes using `cwltool`. Executions automatically output results into their isolated `/workspace/results` folder on the `jupyterhub-home` PVC.

### Workspace File Browser
Users can browse, preview, and download result files directly from their mounted workspace PVC via the Gitargo UI without opening JupyterLab.
