const crypto = require("crypto");
const {
  queryPrometheus,
  parsePrometheusValue,
  extractRouterServiceName,
} = require("../prometheusService");
const { getPodLogErrorsForDay } = require("../lokiService");

/**
 * Extracts ingress TLS certificate expiration details from Kubernetes secrets.
 */
async function extractCertificateHealth(namespace, options = {}) {
  const {
    coreV1Api = null,
    customObjectsApi = null,
    networkingV1Api = null,
  } = options;
  const targetNamespace = namespace || process.env.ARGO_NAMESPACE || "default";
  const certificates = [];
  const now = Date.now();

  if (coreV1Api) {
    try {
      // 1. Discover TLS secret names explicitly referenced by Ingresses or Traefik IngressRoutes or cert-manager in this namespace
      const referencedSecretNames = new Set();

      if (networkingV1Api) {
        try {
          let ingList = null;
          try {
            ingList = await networkingV1Api.listNamespacedIngress({
              namespace: targetNamespace,
            });
          } catch (e) {
            ingList =
              await networkingV1Api.listNamespacedIngress(targetNamespace);
          }
          const ings = ingList?.body?.items || ingList?.items || [];
          for (const ing of ings) {
            for (const tls of ing.spec?.tls || []) {
              if (tls.secretName) referencedSecretNames.add(tls.secretName);
            }
          }
        } catch (e) {}
      }

      if (customObjectsApi) {
        // Traefik IngressRoutes
        try {
          let irList = null;
          try {
            irList = await customObjectsApi.listNamespacedCustomObject({
              group: "traefik.io",
              version: "v1alpha1",
              namespace: targetNamespace,
              plural: "ingressroutes",
            });
          } catch (e) {
            irList = await customObjectsApi.listNamespacedCustomObject(
              "traefik.io",
              "v1alpha1",
              targetNamespace,
              "ingressroutes",
            );
          }
          const irs = irList?.body?.items || irList?.items || [];
          for (const ir of irs) {
            if (ir.spec?.tls?.secretName)
              referencedSecretNames.add(ir.spec.tls.secretName);
          }
        } catch (e) {}

        // cert-manager Certificates
        try {
          let certList = null;
          try {
            certList = await customObjectsApi.listNamespacedCustomObject({
              group: "cert-manager.io",
              version: "v1",
              namespace: targetNamespace,
              plural: "certificates",
            });
          } catch (e) {
            certList = await customObjectsApi.listNamespacedCustomObject(
              "cert-manager.io",
              "v1",
              targetNamespace,
              "certificates",
            );
          }
          const crts = certList?.body?.items || certList?.items || [];
          for (const crt of crts) {
            if (crt.spec?.secretName)
              referencedSecretNames.add(crt.spec.secretName);
          }
        } catch (e) {}
      }

      // 2. Fetch secrets strictly from targetNamespace
      let secretsRes = null;
      try {
        secretsRes = await coreV1Api.listNamespacedSecret({
          namespace: targetNamespace,
        });
      } catch (e1) {
        secretsRes = await coreV1Api.listNamespacedSecret(targetNamespace);
      }
      const secrets = secretsRes?.body?.items || secretsRes?.items || [];

      for (const secret of secrets) {
        const secName = secret.metadata?.name || "";
        const secNamespace = secret.metadata?.namespace;

        // Strict namespace check
        if (secNamespace && secNamespace !== targetNamespace) {
          continue;
        }

        // Must be a TLS secret with cert data
        if (secret.type !== "kubernetes.io/tls" || !secret.data?.["tls.crt"]) {
          continue;
        }

        // Exclude internal cluster system, webhook, or operator secrets
        if (
          secName.startsWith("sh.helm.release") ||
          secName.includes("webhook") ||
          secName.includes("serving-cert") ||
          secName.includes("admission") ||
          secName.endsWith("-ca") ||
          secName.includes("kube-root-ca") ||
          secName.startsWith("builder-token-") ||
          secName.startsWith("default-token-")
        ) {
          continue;
        }

        // If specific ingress/certificate resources exist in this namespace, ensure secret is referenced or managed by cert-manager
        const isReferenced = referencedSecretNames.has(secName);
        const isCertManagerManaged = Boolean(
          secret.metadata?.annotations?.["cert-manager.io/certificate-name"],
        );

        if (
          referencedSecretNames.size > 0 &&
          !isReferenced &&
          !isCertManagerManaged
        ) {
          continue;
        }

        try {
          const certPem = Buffer.from(
            secret.data["tls.crt"],
            "base64",
          ).toString("utf-8");
          const x509 = new crypto.X509Certificate(certPem);
          const validTo = new Date(x509.validTo);
          const daysRemaining = Math.round(
            (validTo.getTime() - now) / (1000 * 60 * 60 * 24),
          );

          certificates.push({
            name: secName,
            subject: x509.subject,
            issuer: x509.issuer,
            validTo: validTo.toISOString(),
            daysRemaining,
            isExpiringSoon: daysRemaining <= 14,
            isExpired: daysRemaining <= 0,
          });
        } catch (certErr) {
          console.warn(
            `[OPERATIONS] Failed to parse cert for secret ${secName}:`,
            certErr.message,
          );
        }
      }
    } catch (err) {
      console.warn(
        `[OPERATIONS] Could not list secrets in namespace ${targetNamespace}:`,
        err.message,
      );
    }
  }

  return certificates;
}

/**
 * Extracts operations metrics (pod status, uptime, restarts, cpu, memory, vulnerabilities, errors)
 * for a given namespace and time window.
 */
async function extractOperationsMetrics(namespace, options = {}) {
  const { coreV1Api = null, customObjectsApi = null, time = null } = options;

  const targetNamespace = namespace || process.env.ARGO_NAMESPACE || "default";
  const now = Date.now();
  const isHistorical = time !== null && time !== undefined;
  const targetTimeMs = isHistorical ? Number(time) * 1000 : now;
  const timestampIso = new Date(targetTimeMs).toISOString();

  // 1. Fetch Pods from K8s if available
  let pods = [];
  if (coreV1Api) {
    try {
      const res = await coreV1Api.listNamespacedPod({
        namespace: targetNamespace,
      });
      pods = res.body?.items || res.items || [];
      // If querying historical time, only include pods that were already alive at that time
      if (isHistorical && pods.length > 0) {
        pods = pods.filter((pod) => {
          if (!pod.status?.startTime) return false;
          return new Date(pod.status.startTime).getTime() <= targetTimeMs;
        });
      }
    } catch (err) {
      console.warn(
        `[OPERATIONS] Could not list pods in namespace ${targetNamespace}:`,
        err.message,
      );
    }
  }

  // 2. Fetch Vulnerability Reports from K8s across target namespace and trivy namespaces
  const vulnsMap = {};
  if (customObjectsApi) {
    const trivyNamespaces = Array.from(
      new Set(
        [
          targetNamespace,
          process.env.TRIVY_NAMESPACE,
          process.env.ARGO_NAMESPACE,
          "trivy-system",
          "default",
        ].filter(Boolean),
      ),
    );

    for (const ns of trivyNamespaces) {
      try {
        let trivyRes = null;
        try {
          trivyRes = await customObjectsApi.listNamespacedCustomObject({
            group: "aquasecurity.github.io",
            version: "v1alpha1",
            namespace: ns,
            plural: "vulnerabilityreports",
          });
        } catch {
          trivyRes = await customObjectsApi.listNamespacedCustomObject(
            "aquasecurity.github.io",
            "v1alpha1",
            ns,
            "vulnerabilityreports",
          );
        }

        const items = trivyRes.body?.items || trivyRes.items || [];
        for (const item of items) {
          // If historical, do not invent or back-project reports to dates before the report was created
          if (isHistorical && item.metadata?.creationTimestamp) {
            const reportCreatedMs = new Date(
              item.metadata.creationTimestamp,
            ).getTime();
            if (reportCreatedMs > targetTimeMs) {
              continue;
            }
          }

          const rName =
            item.metadata?.labels?.["trivy-operator.resource.name"] || "";
          const cName =
            item.metadata?.labels?.["trivy-operator.container.name"] || "";
          const summary = item.report?.summary || {};
          const counts = {
            critical: summary.criticalCount || 0,
            high: summary.highCount || 0,
            medium: summary.mediumCount || 0,
            low: summary.lowCount || 0,
          };

          if (rName && cName) {
            vulnsMap[`${rName}/${cName}`] = counts;
          }
          if (cName && !vulnsMap[cName]) {
            vulnsMap[cName] = counts;
          }
          if (rName && !vulnsMap[rName]) {
            vulnsMap[rName] = counts;
          }
        }
      } catch {
        // Namespace might not contain vulnerability reports
      }
    }
  }

  // 3. Query Loki for log errors that occurred in the 24h window for this day
  let podLogErrors = {};
  try {
    podLogErrors = await getPodLogErrorsForDay(targetNamespace, targetTimeMs);
  } catch (err) {
    // Loki log errors query optional
  }

  // 4. Query Traefik router and service latency across services using 1d window to capture daily response times
  const serviceLatencies = {};
  try {
    const latWindow = "1d";
    // 1. Primary: Traefik router metrics (granular per Ingress/service rule)
    const rSumQuery = `sum by (router) (increase(traefik_router_request_duration_seconds_sum[${latWindow}]))`;
    const rCountQuery = `sum by (router) (increase(traefik_router_request_duration_seconds_count[${latWindow}]))`;
    const [rSumData, rCountData] = await Promise.all([
      queryPrometheus(rSumQuery, time),
      queryPrometheus(rCountQuery, time),
    ]);

    if (
      rSumData?.result &&
      rCountData?.result &&
      rCountData.result.length > 0
    ) {
      const countsByRouter = {};
      for (const r of rCountData.result) {
        const routerName = r.metric?.router;
        if (routerName)
          countsByRouter[routerName] = parsePrometheusValue({ result: [r] });
      }

      for (const r of rSumData.result) {
        const routerName = r.metric?.router;
        if (!routerName) continue;
        const sumSec = parsePrometheusValue({ result: [r] });
        const count = countsByRouter[routerName] || 0;
        if (count > 0 && sumSec > 0) {
          const cleanService = extractRouterServiceName(
            routerName,
            targetNamespace,
          );
          const ms = Number(((sumSec / count) * 1000).toFixed(1));
          if (cleanService) {
            serviceLatencies[cleanService] = ms;
          }
        }
      }
    }

    // 2. Fallback: Traefik service metrics
    if (Object.keys(serviceLatencies).length === 0) {
      const sumQuery = `sum by (service) (increase(traefik_service_request_duration_seconds_sum[${latWindow}]))`;
      const countQuery = `sum by (service) (increase(traefik_service_request_duration_seconds_count[${latWindow}]))`;
      const [sData, cData] = await Promise.all([
        queryPrometheus(sumQuery, time),
        queryPrometheus(countQuery, time),
      ]);

      if (sData?.result && cData?.result) {
        const countsByService = {};
        for (const r of cData.result) {
          const s = r.metric?.service;
          if (s) countsByService[s] = parsePrometheusValue({ result: [r] });
        }

        for (const r of sData.result) {
          const s = r.metric?.service;
          if (!s || /^traefik(?:@|$)/i.test(s) || /^api@internal$/i.test(s))
            continue;
          const sumSec = parsePrometheusValue({ result: [r] });
          const count = countsByService[s] || 0;
          if (count > 0 && sumSec > 0) {
            let clean = s
              .split("@")[0]
              .replace(/-\d+$/, "")
              .replace(/-(?:service|svc)$/i, "");
            clean = clean
              .replace(/-[a-f0-9]{8,10}-[a-z0-9]{4,6}$/i, "")
              .replace(/-[a-z0-9]{5}$/i, "");
            const ms = Number(((sumSec / count) * 1000).toFixed(1));
            serviceLatencies[clean] = ms;
          }
        }
      }
    }
  } catch (err) {
    console.debug(
      "[OPERATIONS] Could not fetch Traefik service latencies:",
      err.message,
    );
  }

  // 5. Query NetObserv eBPF external egress traffic by workload for target namespace
  const workloadEgress = {};
  try {
    const egressWindow = isHistorical ? "1d" : "1d";
    // Match NetObserv external egress by workload for target namespace
    const egressQuery = `sum by (SrcK8S_OwnerName) (increase(netobserv_cluster_external_egress_by_workload_bytes_total{SrcK8S_Namespace="${targetNamespace}"}[${egressWindow}]))`;
    const egressData = await queryPrometheus(egressQuery, time);
    if (
      egressData?.result &&
      Array.isArray(egressData.result) &&
      egressData.result.length > 0
    ) {
      for (const r of egressData.result) {
        const owner = r.metric?.SrcK8S_OwnerName;
        if (owner) {
          workloadEgress[owner] = Math.round(
            parsePrometheusValue({ result: [r] }),
          );
        }
      }
    } else {
      // Fallback: try cAdvisor network transmit bytes if NetObserv has no namespace records
      const cadvisorQuery = `sum by (pod, name) (increase(container_network_transmit_bytes_total{namespace="${targetNamespace}"}[${egressWindow}])) or sum by (pod, name) (increase(container_network_transmit_bytes_total{name=~".*_${targetNamespace}_.*"}[${egressWindow}]))`;
      const cadvisorData = await queryPrometheus(cadvisorQuery, time);
      if (cadvisorData?.result && Array.isArray(cadvisorData.result)) {
        for (const r of cadvisorData.result) {
          const p =
            r.metric?.pod ||
            r.metric?.name?.match(/^k8s_(?:[^_]+)_([^_]+)_/)?.[1];
          if (p) {
            workloadEgress[p] = Math.round(
              parsePrometheusValue({ result: [r] }),
            );
          }
        }
      }
    }
  } catch (err) {
    console.debug(
      "[OPERATIONS] Could not fetch external egress metrics:",
      err.message,
    );
  }

  // 6. Query Prometheus for CPU, Memory, and Error/Restart rates
  const records = [];

  if (pods.length > 0) {
    for (const pod of pods) {
      const podName = pod.metadata?.name;
      if (!podName || podName === "unknown") continue;

      // Skip terminating pods (pods marked for deletion during rollout)
      if (pod.metadata?.deletionTimestamp) continue;

      const phase = pod.status?.phase || "Unknown";
      // Skip dead evicted pods
      if (phase === "Failed" && pod.status?.reason === "Evicted") continue;

      const startTime = pod.status?.startTime
        ? new Date(pod.status.startTime).getTime()
        : targetTimeMs;
      const uptimeSeconds = Math.max(
        0,
        Math.floor((targetTimeMs - startTime) / 1000),
      );

      const containerStatuses = pod.status?.containerStatuses || [
        { name: "main", restartCount: 0 },
      ];

      // Check if this is a JupyterLab session pod (jupyter-<username>-worker)
      let jupyterUser = null;
      if (podName.startsWith("jupyter-")) {
        const jMatch = podName.match(/^jupyter-(.+?)(?:-worker)?$/);
        jupyterUser =
          pod.metadata?.labels?.["hub.jupyter.org/username"] ||
          (jMatch ? jMatch[1] : "user");
      }

      const cleanPod = podName
        .replace(/-[a-f0-9]{8,10}-[a-z0-9]{4,6}$/i, "")
        .replace(/-[a-z0-9]{5}$/i, "");
      const normalizedPod = cleanPod.replace(/^eoapi-(?:ro|rw)-/i, "eoapi-");

      for (const cs of containerStatuses) {
        const cName = cs.name || "main";
        let restartCount = cs.restartCount || 0;
        const vuln = vulnsMap[`${podName}/${cName}`] ||
          vulnsMap[`${cleanPod}/${cName}`] ||
          vulnsMap[`${normalizedPod}/${cName}`] ||
          vulnsMap[cName] ||
          vulnsMap[cleanPod] ||
          vulnsMap[normalizedPod] || {
            critical: 0,
            high: 0,
            medium: 0,
            low: 0,
          };

        // Extract container resource requests and limits from spec
        const containerSpec =
          pod.spec?.containers?.find((c) => c.name === cName) ||
          pod.spec?.containers?.[0];
        const resources = containerSpec?.resources || {};
        const cpuRequest = resources.requests?.cpu
          ? String(resources.requests.cpu)
          : "";
        const cpuLimit = resources.limits?.cpu
          ? String(resources.limits.cpu)
          : "";
        const memRequest = resources.requests?.memory
          ? String(resources.requests.memory)
          : "";
        const memLimit = resources.limits?.memory
          ? String(resources.limits.memory)
          : "";
        const gpuLimit = resources.limits?.["nvidia.com/gpu"]
          ? String(resources.limits["nvidia.com/gpu"])
          : "";

        // Query Prometheus for container CPU (supporting standard pod/namespace labels, CCE name format, and fallback)
        const cpuQuery = `sum(rate(container_cpu_usage_seconds_total{namespace="${targetNamespace}",pod="${podName}",container="${cName}"}[5m])) or sum(rate(container_cpu_usage_seconds_total{name=~"k8s_${cName}_${podName}_${targetNamespace}_.*"}[5m])) or sum(rate(container_cpu_usage_seconds_total{name=~".*_${podName}_.*",name!~".*k8s_POD_.*"}[5m])) or sum(rate(container_cpu_usage_seconds_total{pod=~".*${podName}.*",container!="POD"}[5m]))`;
        const cpuData = await queryPrometheus(cpuQuery, time);
        const cpuCores = parsePrometheusValue(cpuData);

        // Query Prometheus for container Memory (supporting standard pod/namespace labels, CCE name format, and fallback)
        const memQuery = `sum(container_memory_working_set_bytes{namespace="${targetNamespace}",pod="${podName}",container="${cName}"}) or sum(container_memory_working_set_bytes{name=~"k8s_${cName}_${podName}_${targetNamespace}_.*"}) or sum(container_memory_working_set_bytes{name=~".*_${podName}_.*",name!~".*k8s_POD_.*"}) or sum(container_memory_working_set_bytes{pod=~".*${podName}.*",container!="POD"})`;
        const memData = await queryPrometheus(memQuery, time);
        const memBytes = parsePrometheusValue(memData);

        // Map response latency from serviceLatencies for running pods only
        let responseTimeMs = 0;
        if (phase === "Running") {
          for (const [sKey, ms] of Object.entries(serviceLatencies)) {
            if (
              cleanPod.includes(sKey) ||
              sKey.includes(cleanPod) ||
              normalizedPod.includes(sKey) ||
              sKey.includes(normalizedPod) ||
              (cleanPod.includes("raster") && sKey.includes("titiler")) ||
              (cleanPod.includes("vector") && sKey.includes("tipg")) ||
              (cleanPod.includes("stac") && sKey.includes("stac"))
            ) {
              responseTimeMs = ms;
              break;
            }
          }
        }

        // Map external egress bytes for this pod/workload
        let podEgressBytes =
          workloadEgress[podName] ||
          workloadEgress[cleanPod] ||
          workloadEgress[normalizedPod] ||
          0;
        if (!podEgressBytes) {
          for (const [wOwner, b] of Object.entries(workloadEgress)) {
            const normOwner = wOwner.replace(/^eoapi-(?:ro|rw)-/i, "eoapi-");
            if (
              cleanPod.includes(wOwner) ||
              wOwner.includes(cleanPod) ||
              normalizedPod.includes(normOwner) ||
              normOwner.includes(normalizedPod)
            ) {
              podEgressBytes = b;
              break;
            }
          }
        }

        const imageVersion = cs.image || "unknown";
        const isReady = Boolean(cs.ready);
        const podErrors = podLogErrors[podName] || 0;
        let activeErrorCount = 0;
        let isCrashLoop = false;
        let isCurrentlyFailing = false;
        let lastFinishedAt = cs.lastState?.terminated?.finishedAt || null;

        if (isHistorical) {
          // For historical dates, query Prometheus for restarts that occurred during that specific 1d window
          const restartsQuery = `sum(increase(kube_pod_container_status_restarts_total{namespace="${targetNamespace}",pod="${podName}",container="${cName}"}[1d]))`;
          const restartsData = await queryPrometheus(restartsQuery, time);
          const dayRestarts = Math.round(
            parsePrometheusValue(restartsData) || 0,
          );
          restartCount = dayRestarts;
          activeErrorCount =
            podErrors > 0 ? podErrors : dayRestarts > 0 ? 1 : 0;
          isCurrentlyFailing = dayRestarts > 0 || podErrors > 0;
        } else {
          // Live evaluation
          const waitingReason = cs.state?.waiting?.reason || "";
          isCrashLoop = waitingReason === "CrashLoopBackOff";
          const isWaitingError = [
            "Error",
            "ImagePullBackOff",
            "ErrImagePull",
            "CreateContainerConfigError",
          ].includes(waitingReason);

          let isRecentCrash = false;
          if (lastFinishedAt) {
            const finishedMs = new Date(lastFinishedAt).getTime();
            const exitCode = cs.lastState?.terminated?.exitCode;
            if (exitCode !== 0 && now - finishedMs < 15 * 60 * 1000) {
              isRecentCrash = true;
            }
          }

          const isTerminalSuccess =
            phase === "Succeeded" || phase === "Completed";
          const isPendingInit =
            phase === "Pending" && !isWaitingError && !isCrashLoop;
          isCurrentlyFailing =
            isCrashLoop ||
            isWaitingError ||
            (!isReady && isRecentCrash) ||
            phase === "Failed" ||
            (!isTerminalSuccess && phase !== "Running" && !isPendingInit);
          activeErrorCount =
            podErrors > 0 ? podErrors : isCurrentlyFailing ? 1 : 0;
        }

        records.push({
          timestamp: targetTimeMs,
          timestamp_iso: timestampIso,
          namespace: targetNamespace,
          pod: podName,
          container: cName,
          status: phase,
          uptime_seconds: Number(uptimeSeconds),
          restart_count: Number(restartCount),
          error_count: Number(activeErrorCount),
          is_failing: Boolean(isCurrentlyFailing),
          is_crashloop: Boolean(isCrashLoop),
          last_restart_time: lastFinishedAt,
          cpu_usage_cores: Number(cpuCores || 0),
          memory_usage_bytes: Number(memBytes || 0),
          vulnerabilities_critical: Number(vuln.critical),
          vulnerabilities_high: Number(vuln.high),
          vulnerabilities_medium: Number(vuln.medium),
          vulnerabilities_low: Number(vuln.low),
          image_version: String(imageVersion),
          is_ready: Boolean(isReady),
          avg_response_time_ms: Number(responseTimeMs),
          egress_bytes: Number(podEgressBytes || 0),
          uid: pod.metadata?.uid || null,
          start_time:
            pod.status?.startTime || pod.metadata?.creationTimestamp || null,
          jupyter_user: jupyterUser,
          cpu_request: cpuRequest,
          cpu_limit: cpuLimit,
          memory_request: memRequest,
          memory_limit: memLimit,
          gpu_limit: gpuLimit,
        });
      }
    }
  } else if (!isHistorical) {
    // If no pods returned from K8s API directly, create an aggregated placeholder/namespace record
    records.push({
      timestamp: now,
      timestamp_iso: timestampIso,
      namespace: targetNamespace,
      pod: "workspace-aggregate",
      container: "all",
      status: "Active",
      uptime_seconds: 0,
      restart_count: 0,
      error_count: 0,
      is_failing: false,
      is_crashloop: false,
      last_restart_time: null,
      cpu_usage_cores: 0,
      memory_usage_bytes: 0,
      vulnerabilities_critical: 0,
      vulnerabilities_high: 0,
      vulnerabilities_medium: 0,
      vulnerabilities_low: 0,
      image_version: "unknown",
      is_ready: true,
      avg_response_time_ms: 0,
      egress_bytes: 0,
      jupyter_user: null,
      cpu_request: "",
      cpu_limit: "",
      memory_request: "",
      memory_limit: "",
      gpu_limit: "",
    });
  }

  // Attribute or preserve any pods that logged errors in Loki during this window
  const workloadMap = {};
  for (const r of records) {
    const wName = r.pod
      .replace(/-[a-f0-9]{8,10}-[a-z0-9]{4,6}$/i, "")
      .replace(/-[a-z0-9]{5}$/i, "");
    workloadMap[wName] = r;
  }

  for (const [errPod, count] of Object.entries(podLogErrors)) {
    if (!errPod || errPod === "unknown" || count <= 0) continue;
    const wName = errPod
      .replace(/-[a-f0-9]{8,10}-[a-z0-9]{4,6}$/i, "")
      .replace(/-[a-z0-9]{5}$/i, "");
    const activeWorkload = workloadMap[wName];

    if (activeWorkload) {
      // Workload is currently running in K8s! Attribute errors to the active workload without creating a phantom row
      if (activeWorkload.pod !== errPod) {
        activeWorkload.error_count =
          (activeWorkload.error_count || 0) + Number(count);
      }
    } else {
      // Completely terminated workload that is no longer running in K8s
      let errCpuCores = 0;
      let errMemBytes = 0;
      let errCpuLim = "";
      let errMemLim = "";
      let errCpuReq = "";
      let errMemReq = "";

      if (errPod.startsWith("jupyter-")) {
        try {
          const errCpuQuery = `max_over_time(rate(container_cpu_usage_seconds_total{name=~".*_${errPod}_.*",name!~".*k8s_POD_.*"}[5m])[1d:1m]) or sum(rate(container_cpu_usage_seconds_total{name=~".*_${errPod}_.*",name!~".*k8s_POD_.*"}[5m])) or sum(rate(container_cpu_usage_seconds_total{pod=~".*${errPod}.*",container!="POD"}[5m]))`;
          const errMemQuery = `max_over_time(container_memory_working_set_bytes{name=~".*_${errPod}_.*",name!~".*k8s_POD_.*"}[1d]) or sum(container_memory_working_set_bytes{name=~".*_${errPod}_.*",name!~".*k8s_POD_.*"}) or sum(container_memory_working_set_bytes{pod=~".*${errPod}.*",container!="POD"})`;
          const errLimQuery = `kube_pod_container_resource_limits{pod=~"${errPod}.*"}`;
          const errReqQuery = `kube_pod_container_resource_requests{pod=~"${errPod}.*"}`;

          const [cData, mData, limData, reqData] = await Promise.all([
            queryPrometheus(errCpuQuery, time),
            queryPrometheus(errMemQuery, time),
            queryPrometheus(errLimQuery, time),
            queryPrometheus(errReqQuery, time),
          ]);
          errCpuCores = parsePrometheusValue(cData);
          errMemBytes = parsePrometheusValue(mData);

          if (limData?.result && Array.isArray(limData.result)) {
            for (const r of limData.result) {
              if (r.metric?.resource === "cpu" && r.value?.[1])
                errCpuLim = String(r.value[1]);
              if (r.metric?.resource === "memory" && r.value?.[1])
                errMemLim = String(r.value[1]);
            }
          }
          if (reqData?.result && Array.isArray(reqData.result)) {
            for (const r of reqData.result) {
              if (r.metric?.resource === "cpu" && r.value?.[1])
                errCpuReq = String(r.value[1]);
              if (r.metric?.resource === "memory" && r.value?.[1])
                errMemReq = String(r.value[1]);
            }
          }
        } catch (e) {}
      }

      records.push({
        timestamp: targetTimeMs,
        timestamp_iso: timestampIso,
        namespace: targetNamespace,
        pod: errPod,
        container: "main",
        status: "Terminated",
        uptime_seconds: 0,
        restart_count: 0,
        error_count: Number(count),
        is_failing: false,
        is_crashloop: false,
        last_restart_time: null,
        cpu_usage_cores: Number(errCpuCores || 0),
        memory_usage_bytes: Number(errMemBytes || 0),
        vulnerabilities_critical: 0,
        vulnerabilities_high: 0,
        vulnerabilities_medium: 0,
        vulnerabilities_low: 0,
        image_version: "unknown",
        is_ready: false,
        avg_response_time_ms: 0,
        egress_bytes: 0,
        jupyter_user: errPod.startsWith("jupyter-")
          ? errPod.match(/^jupyter-(.+?)(?:-worker)?$/)?.[1] || "user"
          : null,
        cpu_request: errCpuReq,
        cpu_limit: errCpuLim,
        memory_request: errMemReq,
        memory_limit: errMemLim,
        gpu_limit: "",
      });
    }
  }

  return records;
}

module.exports = {
  extractOperationsMetrics,
  extractCertificateHealth,
};
