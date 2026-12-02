# Agent Instructions: Generating GitArgo Telemetry Plugins

This document provides a structured specification and prompt template designed for AI coding agents to implement new GitArgo analytics plugins cleanly and deterministically.

---

## Agent Prompt Template

You can copy and customize the prompt below to ask an AI agent to build a new plugin:

```markdown
Please implement a new GitArgo Analytics plugin according to the specifications in `services/api/lib/plugins/README.md`.

**Target Application Details:**
- **Plugin Name:** `<e.g. jupyter-notebook>`
- **Application Type(s):** `<e.g. jupyter-lab, jupyter-kernel>`
- **Metric Source:** `<Prometheus PromQL | Loki Log Query | REST API>`
- **Key Metrics to Track:** `<e.g. active kernel count, notebook saves, CPU spikes>`
- **Target Endpoints / Paths:** `<e.g. /hub/api, /user/{username}/api/kernels>`

**Requirements:**
1. Create `services/api/lib/plugins/<pluginName>Plugin.js` implementing `{ name, appTypes, extractMetrics(namespace, options) }`.
2. Ensure every record in the returned array adheres strictly to the Analytics Parquet schema:
   - `timestamp` (number, epoch ms)
   - `timestamp_iso` (string, ISO-8601)
   - `namespace` (string)
   - `app_type` (string matching one of appTypes)
   - `endpoint` (string)
   - `method` (string)
   - `status_code` (number)
   - `request_count` (number)
   - `event_category` (string)
   - `event_action` (string)
   - `event_name` (string)
   - `details_json` (stringified JSON)
3. Inactive/Idle Services: If an application is not deployed, inactive, or has received 0 requests in the window, return an empty array `[]` rather than synthetic `status_code: 200` records. This allows the UI and Parquet cold storage to accurately represent the 'Service Not Running or Idle' state without polluting access metrics.
4. Register the plugin in `services/api/lib/plugins/index.js`.
5. Add a test case in `services/api/lib/extractors/extractors.test.js` verifying `extractMetrics`.
6. Run `npm test` in `services/api` to ensure all tests pass.
```

---

## Agent Rules & Quality Checklist

When an agent writes a new plugin, it must observe the following constraints:

1. **Non-Blocking Execution:**
   - Network calls to Prometheus, Loki, or external APIs **must** specify a short timeout (e.g. 4000ms).
   - Wrap external requests in `try...catch` and log a gentle warning (`console.warn`) on network failure.
2. **Schema Type Strictness:**
   - Numbers must be parsed with `parseInt()` or `Number()`, not left as strings.
   - `details_json` must be a valid JSON string (`JSON.stringify({...})`).
3. **Grafana Compatibility:**
   - Do not invent extra top-level fields on the record object, because Parquet files require a uniform schema across all plugins. Extra metadata goes inside `details_json`.
4. **Registration:**
   - The plugin must be imported and added to the `plugins` array in `services/api/lib/plugins/index.js`.
5. **No Fake Status Codes:**
   - Do not emit synthetic HTTP 200 heartbeat records when services are not deployed. Status and health are tracked by the Operations Dashboard, whereas Analytics tracks real service access. Inactive services return `[]`.
