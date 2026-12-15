import React, { useEffect, useState, useRef } from "react";
import {
  commentOutYaml,
  uncommentYaml,
  isYamlDisabled
} from "../utils/yamlUtils";
import {
  CpuChipIcon,
  PlusIcon,
  TrashIcon,
  PencilIcon,
  DocumentMagnifyingGlassIcon,
  ArrowPathIcon,
  XMarkIcon,
  EyeIcon,
  ExclamationTriangleIcon,
  CheckCircleIcon,
  ShieldExclamationIcon,
  ShieldCheckIcon,
  ClockIcon
} from "@heroicons/react/24/outline";
import toast from "react-hot-toast";
import Editor from "@monaco-editor/react";
import YAML from "yaml";
import {
  getApplications,
  getApplication,
  createApplication,
  updateApplication,
  deleteApplication,
  getApplicationStatus,
  deleteApplicationPod,
  Application,
  ApplicationYamls,
  ApplicationStatus,
  getConfig,
  AppConfig,
  IngressConfig,
  getLogs
} from "../utils/api";
import {
  validateDeploymentSecurity,
  autoFixDeploymentSecurity,
  applySecurityFix,
  SecurityWarning
} from "../utils/k8sValidation";

const defaultDeploymentYaml = (name: string) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${name}
spec:
  replicas: 1
  selector:
    matchLabels:
      app.kubernetes.io/service: ${name}
  strategy:
    rollingUpdate:
      maxUnavailable: 0
    type: RollingUpdate
  template:
    metadata:
      labels:
        app.kubernetes.io/service: ${name}
    spec:
      securityContext:
        runAsNonRoot: true
        runAsUser: 101
        fsGroup: 101
      containers:
        - name: ${name}
          image: nginx/nginx-unprivileged:1.31
          imagePullPolicy: Always
          ports:
            - name: http
              containerPort: 8080
              protocol: TCP
          resources:
            limits:
              cpu: "500m"
              memory: 512Mi
            requests:
              cpu: "100m"
              memory: 128Mi
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop:
                - ALL
          volumeMounts:
            - name: tmp-vol
              mountPath: /tmp
            - name: cache-vol
              mountPath: /var/cache/nginx
            - name: run-vol
              mountPath: /var/run
      volumes:
        - name: tmp-vol
          emptyDir: {}
        - name: cache-vol
          emptyDir: {}
        - name: run-vol
          emptyDir: {}`;

const defaultServiceYaml = (name: string) => `apiVersion: v1
kind: Service
metadata:
  name: ${name}
spec:
  type: ClusterIP
  ports:
    - port: 80
      targetPort: http
      protocol: TCP
      name: http
  selector:
    app.kubernetes.io/service: ${name}`;

const generateIngressYaml = (
  name: string,
  namespace: string,
  ingressConfig?: IngressConfig
) => {
  const domain = ingressConfig?.domain || "local";
  const ingressClassName = ingressConfig?.ingressClassName || "traefik";
  const pathType = ingressConfig?.pathType || "Prefix";
  const tlsEnabled = ingressConfig?.tlsEnabled ?? false;
  const dnsTarget = ingressConfig?.dnsTarget || "";
  const certIssuer = ingressConfig?.certIssuer || "";
  const middlewareEnabled = ingressConfig?.middlewareEnabled ?? false;
  const middlewareName = ingressConfig?.middlewareName || "cors-headers";
  const middlewareAnnotationKey =
    ingressConfig?.middlewareAnnotationKey ||
    "traefik.ingress.kubernetes.io/router.middlewares";
  const middlewareAnnotationValueTemplate =
    ingressConfig?.middlewareAnnotationValueTemplate ||
    "${namespace}-${middlewareName}@kubernetescrd";

  const resolvedMiddlewareValue = middlewareAnnotationValueTemplate
    .replace("${namespace}", namespace)
    .replace("${middlewareName}", middlewareName);

  // Avoid collisions across different workspaces/namespaces by using a sub-domain format:
  // appName.namespace.domain (or appName.domain if in default namespace)
  const hostDomain =
    namespace && namespace !== "default"
      ? `${name}.${namespace}.${domain}`
      : `${name}.${domain}`;

  // Annotations
  const annotations: Record<string, string> = {
    ...(ingressConfig?.extraAnnotations || {})
  };
  if (dnsTarget) {
    annotations["external-dns.alpha.kubernetes.io/target"] = dnsTarget;
  }
  if (certIssuer) {
    annotations["cert-manager.io/cluster-issuer"] = certIssuer;
  }
  if (middlewareEnabled) {
    annotations[middlewareAnnotationKey] = resolvedMiddlewareValue;
  }

  const annotationsSection =
    Object.keys(annotations).length > 0
      ? "\n  annotations:\n" +
        Object.entries(annotations)
          .map(([k, v]) => `    ${k}: ${JSON.stringify(v)}`)
          .join("\n")
      : "";

  const tlsSection = tlsEnabled
    ? `\n  tls:\n    - hosts:\n        - ${hostDomain}\n      secretName: ${hostDomain}-tls`
    : "";

  const ingressYaml = `apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: ${name}${annotationsSection}
spec:
  ingressClassName: ${ingressClassName}${tlsSection}
  rules:
    - host: ${hostDomain}
      http:
        paths:
          - path: /
            pathType: ${pathType}
            backend:
              service:
                name: ${name}
                port:
                  number: 80`;

  return ingressYaml;
};

const mergeFormToDeploymentYaml = (
  existingYaml: string,
  appName: string,
  formImage: string,
  formPort: number,
  formCpuLimit: string,
  formMemLimit: string,
  formCpuReq: string,
  formMemReq: string,
  formEnv: { key: string; value: string }[],
  formCommand: string,
  formVolumes: { name: string; mountPath: string }[] = []
): string => {
  let doc: any;
  if (existingYaml && existingYaml.trim()) {
    try {
      doc = YAML.parseDocument(existingYaml);
    } catch {
      doc = null;
    }
  }

  if (!doc || !doc.contents || doc.get("kind") !== "Deployment") {
    doc = YAML.parseDocument(defaultDeploymentYaml(appName));
  }

  doc.setIn(["metadata", "name"], appName);
  doc.setIn(
    ["spec", "selector", "matchLabels", "app.kubernetes.io/service"],
    appName
  );
  doc.setIn(
    ["spec", "template", "metadata", "labels", "app.kubernetes.io/service"],
    appName
  );

  const cPath = ["spec", "template", "spec", "containers", 0];

  doc.setIn([...cPath, "name"], appName);
  doc.setIn([...cPath, "image"], formImage);

  const portsNode = doc.getIn([...cPath, "ports"]);
  if (portsNode && portsNode.items && portsNode.items.length > 0) {
    doc.setIn([...cPath, "ports", 0, "containerPort"], formPort);
  } else {
    doc.setIn(
      [...cPath, "ports"],
      [{ name: "http", containerPort: formPort, protocol: "TCP" }]
    );
  }

  doc.setIn([...cPath, "resources", "limits", "cpu"], formCpuLimit);
  doc.setIn([...cPath, "resources", "limits", "memory"], formMemLimit);
  doc.setIn([...cPath, "resources", "requests", "cpu"], formCpuReq);
  doc.setIn([...cPath, "resources", "requests", "memory"], formMemReq);

  if (formCommand.trim()) {
    const lines = formCommand.trim().split("\n");
    if (lines.length === 1) {
      doc.setIn([...cPath, "command"], ["/bin/sh", "-c", lines[0]]);
    } else {
      doc.setIn([...cPath, "command"], ["/bin/sh", "-c", formCommand.trim()]);
    }
  } else if (doc.hasIn([...cPath, "command"])) {
    doc.deleteIn([...cPath, "command"]);
  }

  if (formEnv.length > 0) {
    const envNode = doc.getIn([...cPath, "env"]);
    const existingEnvs =
      envNode && typeof envNode.toJSON === "function"
        ? envNode.toJSON()
        : Array.isArray(envNode)
          ? envNode
          : [];

    const nonFormEnvs = existingEnvs.filter(
      (e: any) => e && (e.valueFrom || !e.name)
    );

    const updatedFormEnvs = formEnv
      .filter((e) => e.key.trim())
      .map(({ key, value }) => ({ name: key.trim(), value: String(value) }));

    doc.setIn([...cPath, "env"], [...updatedFormEnvs, ...nonFormEnvs]);
  }

  if (formVolumes.length > 0) {
    const updatedMounts = formVolumes
      .filter((v) => v.name.trim() && v.mountPath.trim())
      .map((v) => ({ name: v.name.trim(), mountPath: v.mountPath.trim() }));

    doc.setIn([...cPath, "volumeMounts"], updatedMounts);

    const existingVolsNode = doc.getIn(["spec", "template", "spec", "volumes"]);
    const existingVols =
      existingVolsNode && typeof existingVolsNode.toJSON === "function"
        ? existingVolsNode.toJSON()
        : Array.isArray(existingVolsNode)
          ? existingVolsNode
          : [];

    const nonEmptyDirVols = existingVols.filter((v: any) => v && !v.emptyDir);

    const updatedEmptyDirVols = updatedMounts.map((v) => ({
      name: v.name,
      emptyDir: {}
    }));

    doc.setIn(
      ["spec", "template", "spec", "volumes"],
      [...updatedEmptyDirVols, ...nonEmptyDirVols]
    );
  }

  return doc.toString();
};

const mergeFormToServiceYaml = (
  existingYaml: string,
  appName: string,
  formPort: number,
  annServiceName: string,
  annAllowAnon: boolean,
  annStopUnused: boolean
): string => {
  let doc: any;
  if (existingYaml && existingYaml.trim()) {
    try {
      doc = YAML.parseDocument(existingYaml);
    } catch {
      doc = null;
    }
  }

  if (!doc || !doc.contents || doc.get("kind") !== "Service") {
    doc = YAML.parseDocument(defaultServiceYaml(appName));
  }

  doc.setIn(["metadata", "name"], appName);
  doc.setIn(["spec", "selector", "app.kubernetes.io/service"], appName);

  const hasAnnotations = doc.hasIn(["metadata", "annotations"]);

  if (annServiceName) {
    doc.setIn(
      ["metadata", "annotations", "eoxhub/service-name"],
      annServiceName
    );
  } else if (hasAnnotations) {
    doc.deleteIn(["metadata", "annotations", "eoxhub/service-name"]);
  }

  if (annAllowAnon) {
    doc.setIn(["metadata", "annotations", "eoxhub/allow-anonymous"], "true");
  } else if (hasAnnotations) {
    doc.deleteIn(["metadata", "annotations", "eoxhub/allow-anonymous"]);
  }

  if (annStopUnused) {
    doc.setIn(["metadata", "annotations", "eoxhub/stop-if-unused"], "true");
  } else if (hasAnnotations) {
    doc.deleteIn(["metadata", "annotations", "eoxhub/stop-if-unused"]);
  }

  if (doc.hasIn(["metadata", "annotations"])) {
    const ann = doc.getIn(["metadata", "annotations"]);
    if (ann && typeof ann.toJSON === "function") {
      const annObj = ann.toJSON();
      if (annObj && Object.keys(annObj).length === 0) {
        doc.deleteIn(["metadata", "annotations"]);
      }
    }
  }

  const portsNode = doc.getIn(["spec", "ports"]);
  if (portsNode && portsNode.items && portsNode.items.length > 0) {
    doc.setIn(["spec", "ports", 0, "targetPort"], formPort);
  } else {
    doc.setIn(
      ["spec", "ports"],
      [{ port: 80, targetPort: formPort, protocol: "TCP", name: "http" }]
    );
  }

  return doc.toString();
};

const mergeFormToIngressYaml = (
  existingYaml: string,
  appName: string,
  namespace: string,
  ingressConfig?: IngressConfig
): string => {
  let doc: any;
  if (existingYaml && existingYaml.trim()) {
    try {
      doc = YAML.parseDocument(existingYaml);
    } catch {
      doc = null;
    }
  }

  if (!doc || !doc.contents || doc.get("kind") !== "Ingress") {
    return generateIngressYaml(appName, namespace, ingressConfig);
  }

  const domain = ingressConfig?.domain || "local";
  const expectedHost =
    namespace && namespace !== "default"
      ? `${appName}.${namespace}.${domain}`
      : `${appName}.${domain}`;

  doc.setIn(["metadata", "name"], appName);

  const rulesNode = doc.getIn(["spec", "rules"]);
  if (rulesNode && rulesNode.items && rulesNode.items.length > 0) {
    rulesNode.items.forEach((rule: any, rIdx: number) => {
      const currentHost = String(rule.get("host") || "");
      if (
        !currentHost ||
        currentHost.endsWith(`.${domain}`) ||
        currentHost.includes("my-app")
      ) {
        doc.setIn(["spec", "rules", rIdx, "host"], expectedHost);
      }

      const pathsNode = rule.getIn(["http", "paths"]);
      if (pathsNode && pathsNode.items && pathsNode.items.length > 0) {
        pathsNode.items.forEach((p: any, pIdx: number) => {
          doc.setIn(
            [
              "spec",
              "rules",
              rIdx,
              "http",
              "paths",
              pIdx,
              "backend",
              "service",
              "name"
            ],
            appName
          );
        });
      }
    });
  }

  const tlsNode = doc.getIn(["spec", "tls"]);
  if (tlsNode && tlsNode.items && tlsNode.items.length > 0) {
    tlsNode.items.forEach((t: any, tIdx: number) => {
      doc.setIn(["spec", "tls", tIdx, "hosts", 0], expectedHost);
      doc.setIn(["spec", "tls", tIdx, "secretName"], `${expectedHost}-tls`);
    });
  }

  return doc.toString();
};

const ApplicationsView: React.FC = () => {
  const [apps, setApps] = useState<Application[]>([]);
  const [statuses, setStatuses] = useState<Record<string, ApplicationStatus>>(
    {}
  );
  const [appYamls, setAppYamls] = useState<Record<string, ApplicationYamls>>(
    {}
  );
  const isAppDisabled = (appName: string) => {
    const yamls = appYamls[appName];
    if (!yamls) return false;
    return isYamlDisabled(yamls.deployment || "");
  };
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Modal states
  const [showFormModal, setShowFormModal] = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [showLogModal, setShowLogModal] = useState(false);
  const [vulnFilterOnlyAction, setVulnFilterOnlyAction] =
    useState<boolean>(true);

  // Selected Application states for modals
  const [selectedAppName, setSelectedAppName] = useState<string>("");
  const [isEditing, setIsEditing] = useState(false);
  const [expertMode, setExpertMode] = useState(false);
  const [isParseable, setIsParseable] = useState(true);
  const [formEnv, setFormEnv] = useState<{ key: string; value: string }[]>([]);
  const [formCommand, setFormCommand] = useState("");

  // Warning modal state
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [securityWarnings, setSecurityWarnings] = useState<SecurityWarning[]>(
    []
  );
  const [ignoreWarningsChecked, setIgnoreWarningsChecked] = useState(false);
  const [pendingSaveParams, setPendingSaveParams] = useState<{
    appName: string;
    yamls: ApplicationYamls;
  } | null>(null);

  // Security Overview Modal state
  const [showSecurityOverviewModal, setShowSecurityOverviewModal] =
    useState(false);
  const [selectedSecurityAppName, setSelectedSecurityAppName] =
    useState<string>("");

  const handleOpenSecurityModal = (appName: string) => {
    setSelectedSecurityAppName(appName);
    setShowSecurityOverviewModal(true);
  };

  // Logs modal state
  const [logPodName, setLogPodName] = useState("");
  const [logsText, setLogsText] = useState("Loading logs...");
  const [logsLoading, setLogsLoading] = useState(false);

  // Form Mode Inputs
  const [formName, setFormName] = useState("");
  const [formImage, setFormImage] = useState("nginx/nginx-unprivileged:1.31");
  const [formPort, setFormPort] = useState(8080);
  const [formCpuLimit, setFormCpuLimit] = useState("500m");
  const [formMemLimit, setFormMemLimit] = useState("512Mi");
  const [formCpuReq, setFormCpuReq] = useState("100m");
  const [formMemReq, setFormMemReq] = useState("128Mi");
  const [formIsPublic, setFormIsPublic] = useState(false);
  const [formVolumes, setFormVolumes] = useState<
    { name: string; mountPath: string }[]
  >([
    { name: "tmp-vol", mountPath: "/tmp" },
    { name: "cache-vol", mountPath: "/var/cache/nginx" },
    { name: "run-vol", mountPath: "/var/run" }
  ]);

  // EOXHub service annotations
  const [annServiceName, setAnnServiceName] = useState("");
  const [annAllowAnon, setAnnAllowAnon] = useState(false);
  const [annStopUnused, setAnnStopUnused] = useState(false);

  // YAML input states for Expert mode
  const [yamlDeployment, setYamlDeployment] = useState("");
  const [yamlService, setYamlService] = useState("");
  const [yamlIngress, setYamlIngress] = useState("");
  const [activeYamlTab, setActiveYamlTab] = useState<
    "deployment" | "service" | "ingress"
  >("deployment");

  const isFetchingRef = useRef(false);

  const loadData = async () => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    try {
      setRefreshing(true);
      const [applications, appConfig] = await Promise.all([
        getApplications(),
        getConfig()
      ]);
      setApps(applications);
      setConfig(appConfig);

      // Populate YAMLs immediately from pre-fetched server response
      const newYamls: Record<string, ApplicationYamls> = {};
      applications.forEach((app: any) => {
        if (app.yamls) {
          newYamls[app.name] = app.yamls;
        }
      });
      setAppYamls((prev) => ({ ...prev, ...newYamls }));

      // Fetch statuses progressively in small background batches (3 at a time)
      const batchSize = 3;
      for (let i = 0; i < applications.length; i += batchSize) {
        const batch = applications.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (app) => {
            try {
              const status = await getApplicationStatus(app.name);
              if (status) {
                setStatuses((prev) => ({ ...prev, [app.name]: status }));
              }
            } catch (err) {
              console.warn(`Error loading status for ${app.name}`, err);
            }
          })
        );
      }
    } catch (err: any) {
      toast.error("Failed to fetch applications list: " + err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
      isFetchingRef.current = false;
    }
  };

  useEffect(() => {
    loadData();
    // Auto-refresh applications and statuses every 10 seconds
    const interval = setInterval(() => {
      loadData();
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  const handleOpenNewModal = () => {
    setIsEditing(false);
    setExpertMode(false);
    setIsParseable(true);
    setFormName("");
    setFormImage("nginx/nginx-unprivileged:1.31");
    setFormPort(8080);
    setFormCpuLimit("500m");
    setFormMemLimit("512Mi");
    setFormCpuReq("100m");
    setFormMemReq("128Mi");
    setFormVolumes([
      { name: "tmp-vol", mountPath: "/tmp" },
      { name: "cache-vol", mountPath: "/var/cache/nginx" },
      { name: "run-vol", mountPath: "/var/run" }
    ]);
    setFormIsPublic(false);
    setAnnServiceName("");
    setAnnAllowAnon(false);
    setAnnStopUnused(false);
    setFormEnv([]);
    setFormCommand("");

    setYamlDeployment(defaultDeploymentYaml("my-app"));
    setYamlService(defaultServiceYaml("my-app"));
    setYamlIngress(
      generateIngressYaml(
        "my-app",
        config?.defaults?.namespace || "default",
        config?.ingress
      )
    );
    setActiveYamlTab("deployment");

    setShowFormModal(true);
  };

  const parseYamlToForm = (depYamlStr: string, svcYamlStr: string) => {
    try {
      const dep = YAML.parse(depYamlStr);
      const svc = YAML.parse(svcYamlStr);

      if (!dep || dep.kind !== "Deployment") return false;

      const container = dep.spec?.template?.spec?.containers?.[0];
      if (!container) return false;

      // Extract form values
      const name = dep.metadata?.name || "";
      const image = container.image || "";
      const port = container.ports?.[0]?.containerPort || 80;
      const cpuLimit = container.resources?.limits?.cpu || "500m";
      const memLimit = container.resources?.limits?.memory || "512Mi";
      const cpuReq = container.resources?.requests?.cpu || "100m";
      const memReq = container.resources?.requests?.memory || "128Mi";

      // Extract env variables
      const envs: { key: string; value: string }[] = [];
      if (Array.isArray(container.env)) {
        container.env.forEach((e: any) => {
          if (e && e.name) {
            envs.push({ key: e.name, value: String(e.value ?? "") });
          }
        });
      }

      // Extract command
      let command = "";
      if (Array.isArray(container.command)) {
        if (
          container.command[0] === "/bin/sh" &&
          container.command[1] === "-c" &&
          typeof container.command[2] === "string"
        ) {
          command = container.command[2];
        } else {
          command = container.command.join(" ");
        }
      }

      // Extract volumeMounts
      const volumeMounts: { name: string; mountPath: string }[] = [];
      if (Array.isArray(container.volumeMounts)) {
        container.volumeMounts.forEach((vm: any) => {
          if (vm && vm.name && vm.mountPath) {
            volumeMounts.push({
              name: String(vm.name),
              mountPath: String(vm.mountPath)
            });
          }
        });
      }

      // Extract service annotations
      const svcAnnotations = svc?.metadata?.annotations || {};
      const serviceName = svcAnnotations["eoxhub/service-name"] || "";
      const allowAnon = svcAnnotations["eoxhub/allow-anonymous"] === "true";
      const stopUnused = svcAnnotations["eoxhub/stop-if-unused"] === "true";

      setFormName(name);
      setFormImage(image);
      setFormPort(port);
      setFormCpuLimit(cpuLimit);
      setFormMemLimit(memLimit);
      setFormCpuReq(cpuReq);
      setFormMemReq(memReq);
      setFormEnv(envs);
      setFormCommand(command);
      setFormVolumes(volumeMounts);
      setAnnServiceName(serviceName);
      setAnnAllowAnon(allowAnon);
      setAnnStopUnused(stopUnused);

      return true;
    } catch (err) {
      console.warn("Failed to parse YAML back into form inputs", err);
      return false;
    }
  };

  const handleOpenEditModal = async (appName: string) => {
    setIsEditing(true);
    setSelectedAppName(appName);
    setActiveYamlTab("deployment");

    const loadingToast = toast.loading("Loading application config...");
    try {
      const yamls = await getApplication(appName);
      const disabled = isYamlDisabled(yamls.deployment || "");

      const rawDep = disabled
        ? uncommentYaml(yamls.deployment || "")
        : yamls.deployment || "";
      const rawSvc = disabled
        ? uncommentYaml(yamls.service || "")
        : yamls.service || "";
      const rawIng =
        disabled && yamls.ingress
          ? uncommentYaml(yamls.ingress)
          : yamls.ingress || "";

      setYamlDeployment(rawDep);
      setYamlService(rawSvc);
      setYamlIngress(rawIng);

      // Try to parse into form state. If successful, we can offer Guided Form!
      const parsedSuccessfully = parseYamlToForm(rawDep, rawSvc);
      setFormIsPublic(!!rawIng);
      setIsParseable(parsedSuccessfully);
      setExpertMode(!parsedSuccessfully); // default to form if parseable, else expert

      setShowFormModal(true);
      toast.dismiss(loadingToast);
    } catch (err: any) {
      toast.error("Failed to load application configuration: " + err.message, {
        id: loadingToast
      });
    }
  };

  const handleOpenStatusModal = async (appName: string) => {
    setSelectedAppName(appName);
    setShowStatusModal(true);
    // Refresh status for this app
    try {
      const status = await getApplicationStatus(appName);
      setStatuses((prev) => ({ ...prev, [appName]: status }));
    } catch (err) {
      console.warn("Failed to refresh status", err);
    }
  };

  const handleDeleteApp = async (appName: string) => {
    if (
      !window.confirm(
        `Are you sure you want to delete application "${appName}"? This deletes files from Git repository and tears down deployments.`
      )
    ) {
      return;
    }
    const delToast = toast.loading(`Deleting application "${appName}"...`);
    try {
      await deleteApplication(appName);
      toast.success(`Application "${appName}" deleted successfully.`, {
        id: delToast
      });
      loadData();
    } catch (err: any) {
      toast.error(`Failed to delete application: ${err.message}`, {
        id: delToast
      });
    }
  };

  const handleToggleDisableApp = async (
    appName: string,
    currentlyDisabled: boolean
  ) => {
    const actionText = currentlyDisabled ? "Enabling" : "Disabling";
    const toggleToast = toast.loading(
      `${actionText} application "${appName}"...`
    );
    try {
      // 1. Fetch current YAMLs
      const yamls = await getApplication(appName);

      // 2. Modify YAMLs
      let updatedYamls: ApplicationYamls;
      if (currentlyDisabled) {
        updatedYamls = {
          deployment: uncommentYaml(yamls.deployment || ""),
          service: uncommentYaml(yamls.service || ""),
          ingress: yamls.ingress ? uncommentYaml(yamls.ingress) : undefined
        };
      } else {
        updatedYamls = {
          deployment: commentOutYaml(yamls.deployment || ""),
          service: commentOutYaml(yamls.service || ""),
          ingress: yamls.ingress ? commentOutYaml(yamls.ingress) : undefined
        };
      }

      // 3. Save updated YAMLs
      await updateApplication(
        appName,
        updatedYamls,
        `${actionText} application ${appName}`
      );
      toast.success(
        `Application "${appName}" ${
          currentlyDisabled ? "enabled" : "disabled"
        } successfully.`,
        {
          id: toggleToast
        }
      );
      loadData();
    } catch (err: any) {
      toast.error(
        `Failed to ${currentlyDisabled ? "enable" : "disable"} application: ${
          err.message
        }`,
        {
          id: toggleToast
        }
      );
    }
  };

  const handlePodRestart = async (podName: string) => {
    if (
      !window.confirm(
        `Are you sure you want to restart (delete) pod "${podName}"?`
      )
    ) {
      return;
    }
    const restartToast = toast.loading(`Restarting pod "${podName}"...`);
    try {
      await deleteApplicationPod(selectedAppName, podName);
      toast.success(`Pod "${podName}" is restarting.`, { id: restartToast });
      // Refresh status modal after 1.5 seconds
      setTimeout(async () => {
        try {
          const status = await getApplicationStatus(selectedAppName);
          setStatuses((prev) => ({ ...prev, [selectedAppName]: status }));
        } catch (err) {
          console.warn("Failed to update status after restart", err);
        }
      }, 1500);
    } catch (err: any) {
      toast.error(`Failed to restart pod: ${err.message}`, {
        id: restartToast
      });
    }
  };

  const handleViewLogs = async (podName: string) => {
    setLogPodName(podName);
    setLogsText("Fetching logs from Loki...");
    setLogsLoading(true);
    setShowLogModal(true);
    try {
      const logs = await getLogs(podName, "pod");
      let logsTextVal = "";
      if (logs) {
        if (typeof logs === "object") {
          logsTextVal = JSON.stringify(logs, null, 2);
        } else {
          logsTextVal = String(logs);
        }
      } else {
        logsTextVal = "No logs found for this container.";
      }
      setLogsText(logsTextVal);
    } catch (err: any) {
      setLogsText(
        "Failed to load logs: " + (err.response?.data?.message || err.message)
      );
    } finally {
      setLogsLoading(false);
    }
  };

  const syncFormToYaml = (nameToUse?: string) => {
    const name = nameToUse || formName.trim() || "my-app";

    const depYaml = mergeFormToDeploymentYaml(
      yamlDeployment,
      name,
      formImage,
      formPort,
      formCpuLimit,
      formMemLimit,
      formCpuReq,
      formMemReq,
      formEnv,
      formCommand,
      formVolumes
    );
    setYamlDeployment(depYaml);

    const svcYaml = mergeFormToServiceYaml(
      yamlService,
      name,
      formPort,
      annServiceName,
      annAllowAnon,
      annStopUnused
    );
    setYamlService(svcYaml);

    let ingYaml = "";
    if (formIsPublic) {
      ingYaml = mergeFormToIngressYaml(
        yamlIngress,
        name,
        config?.defaults?.namespace || "default",
        config?.ingress
      );
      setYamlIngress(ingYaml);
    } else {
      setYamlIngress("");
    }

    return {
      deployment: depYaml,
      service: svcYaml,
      ingress: formIsPublic ? ingYaml : ""
    };
  };

  const executeSaveApplication = async (
    appName: string,
    yamls: ApplicationYamls
  ) => {
    const saveToast = toast.loading("Saving application deployment...");
    try {
      if (isEditing) {
        await updateApplication(appName, yamls);
        toast.success(`Application "${appName}" updated successfully.`, {
          id: saveToast
        });
      } else {
        await createApplication(appName, yamls);
        toast.success(`Application "${appName}" created successfully.`, {
          id: saveToast
        });
      }

      setShowFormModal(false);
      setShowWarningModal(false);
      setPendingSaveParams(null);
      loadData();
    } catch (err: any) {
      const serverMsg =
        err.response?.data?.message || err.message || "Unknown error";
      toast.error(`Failed to save application: ${serverMsg}`, {
        id: saveToast
      });
    }
  };

  const handleSaveApplication = async (e: React.FormEvent) => {
    e.preventDefault();

    let appName = isEditing ? selectedAppName : formName.trim();
    if (!appName) {
      if (expertMode) {
        try {
          const parsed = YAML.parse(yamlDeployment);
          appName = parsed?.metadata?.name || "";
        } catch (e) {
          console.debug(
            "Failed to parse deployment name from raw YAML during sync",
            e
          );
        }
      }
    }

    if (!appName) {
      toast.error("Application name is required.");
      return;
    }

    let finalDeployment = yamlDeployment;
    let finalService = yamlService;
    let finalIngress = yamlIngress;

    if (!expertMode) {
      const synced = syncFormToYaml(appName);
      finalDeployment = synced.deployment;
      finalService = synced.service;
      finalIngress = synced.ingress;
    }

    const yamls: ApplicationYamls = {
      deployment: finalDeployment,
      service: finalService,
      ingress:
        formIsPublic || (expertMode && finalIngress) ? finalIngress : undefined
    };

    let ignoreWarnings = false;
    try {
      const parsedDep = YAML.parse(finalDeployment);
      ignoreWarnings =
        parsedDep?.metadata?.annotations?.["gitargo.eox.at/ignore-warnings"] ===
        "true";
    } catch {
      // Ignore parse errors
    }

    if (!ignoreWarnings) {
      const warnings = validateDeploymentSecurity(finalDeployment);
      if (warnings.length > 0) {
        setSecurityWarnings(warnings);
        setPendingSaveParams({ appName, yamls });
        setIgnoreWarningsChecked(false);
        setShowWarningModal(true);
        return;
      }
    }

    await executeSaveApplication(appName, yamls);
  };

  const handleSaveAnywayClick = () => {
    if (!pendingSaveParams) return;
    const { appName } = pendingSaveParams;
    let yamls = pendingSaveParams.yamls;

    if (ignoreWarningsChecked) {
      try {
        const doc = YAML.parseDocument(yamls.deployment);
        doc.setIn(
          ["metadata", "annotations", "gitargo.eox.at/ignore-warnings"],
          "true"
        );
        yamls = {
          ...yamls,
          deployment: doc.toString()
        };
      } catch (e) {
        console.error("Failed to add ignore warnings annotation", e);
      }
    }

    executeSaveApplication(appName, yamls);
  };

  const handleFixSpecificIssueInModal = (issueId: string) => {
    if (!pendingSaveParams) return;
    const { appName, yamls } = pendingSaveParams;
    const fixedDep = applySecurityFix(yamls.deployment, issueId);

    const updatedYamls = { ...yamls, deployment: fixedDep };
    const remainingWarnings = validateDeploymentSecurity(fixedDep);

    setPendingSaveParams({ appName, yamls: updatedYamls });
    setSecurityWarnings(remainingWarnings);
    setYamlDeployment(fixedDep);

    if (remainingWarnings.length === 0) {
      toast.success("All security issues resolved!");
    } else {
      toast.success("Security issue resolved!");
    }
  };

  const handleAutoFixInModal = () => {
    if (!pendingSaveParams) return;
    const { appName } = pendingSaveParams;
    let yamls = pendingSaveParams.yamls;

    const fixedDep = autoFixDeploymentSecurity(yamls.deployment);
    yamls = { ...yamls, deployment: fixedDep };

    if (ignoreWarningsChecked) {
      try {
        const doc = YAML.parseDocument(yamls.deployment);
        doc.setIn(
          ["metadata", "annotations", "gitargo.eox.at/ignore-warnings"],
          "true"
        );
        yamls = {
          ...yamls,
          deployment: doc.toString()
        };
      } catch (e) {
        console.error("Failed to add ignore warnings annotation", e);
      }
    }

    executeSaveApplication(appName, yamls);
  };

  const handleFixSpecificIssueForApp = async (
    appName: string,
    issueId: string
  ) => {
    const yamls = appYamls[appName];
    if (!yamls || !yamls.deployment) {
      toast.error(`Application configuration for "${appName}" not found.`);
      return;
    }

    const fixToast = toast.loading(
      `Resolving security issue for "${appName}"...`
    );
    try {
      const fixedDep = applySecurityFix(yamls.deployment, issueId);
      const updatedYamls: ApplicationYamls = {
        ...yamls,
        deployment: fixedDep
      };

      await updateApplication(
        appName,
        updatedYamls,
        `Fix security issue ${issueId} for ${appName}`
      );
      toast.success(`Security issue resolved for "${appName}"!`, {
        id: fixToast
      });

      const remaining = validateDeploymentSecurity(fixedDep);
      if (remaining.length === 0) {
        setShowSecurityOverviewModal(false);
      }
      loadData();
    } catch (err: any) {
      toast.error(`Failed to resolve security issue: ${err.message}`, {
        id: fixToast
      });
    }
  };

  const handleAutoFixForApp = async (appName: string) => {
    const yamls = appYamls[appName];
    if (!yamls || !yamls.deployment) {
      toast.error(`Application configuration for "${appName}" not found.`);
      return;
    }

    const fixToast = toast.loading(
      `Applying security fixes to "${appName}"...`
    );
    try {
      const fixedDep = autoFixDeploymentSecurity(yamls.deployment);
      const updatedYamls: ApplicationYamls = {
        ...yamls,
        deployment: fixedDep
      };

      await updateApplication(
        appName,
        updatedYamls,
        `Auto-fix security context for ${appName}`
      );
      toast.success(
        `Security configuration for "${appName}" automatically fixed & deployed!`,
        { id: fixToast }
      );
      setShowSecurityOverviewModal(false);
      loadData();
    } catch (err: any) {
      toast.error(`Failed to auto-fix security: ${err.message}`, {
        id: fixToast
      });
    }
  };

  const getAppSecurityWarnings = (appName: string): SecurityWarning[] => {
    const yamls = appYamls[appName];
    if (!yamls || !yamls.deployment) return [];
    try {
      const disabled = isYamlDisabled(yamls.deployment);
      const rawDep = disabled
        ? uncommentYaml(yamls.deployment)
        : yamls.deployment;

      const parsedDep = YAML.parse(rawDep);
      if (
        parsedDep?.metadata?.annotations?.["gitargo.eox.at/ignore-warnings"] ===
        "true"
      ) {
        return [];
      }
      return validateDeploymentSecurity(rawDep);
    } catch {
      return [];
    }
  };

  const getIngressUrls = (appName: string): { url: string; host: string }[] => {
    const yamls = appYamls[appName];
    const domain = config?.ingress?.domain || "local";
    const defaultProto = config?.ingress?.tlsEnabled ? "https" : "http";
    const namespace = config?.defaults?.namespace || "default";

    const defaultHost =
      namespace && namespace !== "default"
        ? `${appName}.${namespace}.${domain}`
        : `${appName}.${domain}`;
    const defaultUrl = `${defaultProto}://${defaultHost}`;

    if (!yamls || !yamls.ingress) {
      if (
        apps.find((a) => a.name === appName)?.files.includes("ingress.yaml")
      ) {
        return [{ url: defaultUrl, host: defaultHost }];
      }
      return [];
    }

    try {
      const disabled = isYamlDisabled(yamls.ingress);
      const rawIngress = disabled
        ? uncommentYaml(yamls.ingress)
        : yamls.ingress;
      const parsed = YAML.parse(rawIngress);

      if (!parsed || parsed.kind !== "Ingress") {
        return [{ url: defaultUrl, host: defaultHost }];
      }

      const tlsHosts = new Set<string>();
      if (Array.isArray(parsed.spec?.tls)) {
        parsed.spec.tls.forEach((t: any) => {
          if (Array.isArray(t?.hosts)) {
            t.hosts.forEach((h: string) => h && tlsHosts.add(h));
          }
        });
      }

      const urls: { url: string; host: string }[] = [];
      const seenHosts = new Set<string>();

      if (Array.isArray(parsed.spec?.rules)) {
        parsed.spec.rules.forEach((rule: any) => {
          const host = rule?.host;
          if (host && !seenHosts.has(host)) {
            seenHosts.add(host);
            const isTls = tlsHosts.has(host) || config?.ingress?.tlsEnabled;
            const proto = isTls ? "https" : "http";
            urls.push({ url: `${proto}://${host}`, host });
          }
        });
      }

      if (urls.length === 0) {
        return [{ url: defaultUrl, host: defaultHost }];
      }

      return urls;
    } catch {
      return [{ url: defaultUrl, host: defaultHost }];
    }
  };

  const getVulnerabilityActionStats = (appName: string) => {
    const status = statuses[appName];
    if (!status?.vulnerabilities || status.vulnerabilities.length === 0) {
      return {
        hasReports: false,
        totalCount: 0,
        actionRequiredCount: 0,
        kevCount: 0,
        highEpssCount: 0,
        fixableCount: 0,
        criticalOrHighCount: 0
      };
    }

    let totalCount = 0;
    let actionRequiredCount = 0;
    let kevCount = 0;
    let highEpssCount = 0;
    let fixableCount = 0;
    let criticalOrHighCount = 0;

    for (const report of status.vulnerabilities) {
      const s = report.summary || ({} as any);
      criticalOrHighCount += (s.criticalCount || 0) + (s.highCount || 0);
      const vulns = report.topVulnerabilities || [];
      totalCount +=
        s.totalCount ||
        vulns.length ||
        (s.criticalCount || 0) +
          (s.highCount || 0) +
          (s.mediumCount || 0) +
          (s.lowCount || 0);

      actionRequiredCount +=
        s.actionRequiredCount ??
        vulns.filter(
          (v: any) =>
            v.actionRequired ||
            v.isKev ||
            (v.epssScore && v.epssScore >= 0.1) ||
            (v.isFixable &&
              (v.severity === "CRITICAL" || v.severity === "HIGH"))
        ).length;
      kevCount += s.kevCount ?? vulns.filter((v: any) => v.isKev).length;
      highEpssCount +=
        s.highEpssCount ??
        vulns.filter((v: any) => v.epssScore && v.epssScore >= 0.1).length;
      fixableCount +=
        s.fixableCount ?? vulns.filter((v: any) => v.isFixable).length;
    }

    return {
      hasReports: true,
      totalCount,
      actionRequiredCount,
      kevCount,
      highEpssCount,
      fixableCount,
      criticalOrHighCount
    };
  };

  const getOverallStatusBadge = (appName: string) => {
    if (isAppDisabled(appName)) {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-500 border border-gray-300">
          Disabled
        </span>
      );
    }
    const status = statuses[appName];
    if (!status)
      return (
        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-800">
          Pending
        </span>
      );
    if (status.namespaceWarning) {
      return (
        <span
          className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300 flex items-center w-max"
          title={status.namespaceWarning.message}
        >
          <ExclamationTriangleIcon className="h-3.5 w-3.5 mr-1 text-amber-600" />
          Namespace Mismatch ('{status.namespaceWarning.configured}')
        </span>
      );
    }

    if (!status.deployed)
      return (
        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-yellow-100 text-yellow-800">
          Waiting for Sync
        </span>
      );

    const pods = status.pods || [];
    if (pods.length === 0)
      return (
        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-yellow-100 text-yellow-800">
          Scaling
        </span>
      );

    const crashCount = pods.filter(
      (p) => p.phase === "Failed" || p.restarts > 3
    ).length;
    const runningCount = pods.filter((p) => p.phase === "Running").length;

    if (crashCount > 0) {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800">
          Degraded ({crashCount} Pod Issues)
        </span>
      );
    }

    if (runningCount === pods.length) {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-800 flex items-center w-max">
          <CheckCircleIcon className="h-4 w-4 mr-1 text-green-600" /> Healthy (
          {runningCount}/{pods.length})
        </span>
      );
    }

    return (
      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">
        Progressing
      </span>
    );
  };

  return (
    <div className="flex flex-col flex-1 h-full bg-gray-50 overflow-hidden min-h-0">
      {/* View Header */}
      <header className="bg-white border-b border-gray-200 px-8 py-5 flex justify-between items-center flex-shrink-0 z-10 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-[#004170] flex items-center">
            <CpuChipIcon className="h-7 w-7 mr-3 text-[#004170]" />
            Applications Management
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Deploy microservices and frontend apps. Managed automatically via
            GitOps and Kubernetes.
          </p>
        </div>
        <div className="flex space-x-3">
          <button
            onClick={loadData}
            disabled={refreshing}
            className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#004170] transition-all"
          >
            <ArrowPathIcon
              className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
          <button
            onClick={handleOpenNewModal}
            className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-[#004170] hover:bg-[#002f54] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#004170] transition-all"
          >
            <PlusIcon className="h-4 w-4 mr-2" />
            New Application
          </button>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-8 max-w-7xl mx-auto w-full space-y-6 pb-8 min-h-0">
        {loading ? (
          <div className="flex justify-center items-center h-64">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#004170]"></div>
          </div>
        ) : apps.length === 0 ? (
          <div className="text-center bg-white shadow rounded-lg p-16">
            <CpuChipIcon className="mx-auto h-12 w-12 text-gray-400" />
            <h3 className="mt-2 text-sm font-medium text-gray-900">
              No applications
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              Get started by creating a new microservice.
            </p>
            <div className="mt-6">
              <button
                onClick={handleOpenNewModal}
                className="inline-flex items-center px-4 py-2 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-[#004170] hover:bg-[#002f54] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
              >
                <PlusIcon className="-ml-1 mr-2 h-5 w-5" aria-hidden="true" />
                New Application
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-white shadow overflow-x-auto sm:rounded-lg">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"
                  >
                    Application Name
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"
                  >
                    Storage Files
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"
                  >
                    Status
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider pr-8"
                  >
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {apps.map((app) => (
                  <tr
                    key={app.name}
                    className={`hover:bg-gray-50 transition-colors ${
                      isAppDisabled(app.name) ? "opacity-60 bg-gray-50/50" : ""
                    }`}
                  >
                    <td className="px-6 py-4 min-w-[260px]">
                      <div className="flex items-center">
                        <div className="flex-shrink-0 h-10 w-10 flex items-center justify-center bg-blue-50 text-[#004170] rounded-lg">
                          <CpuChipIcon className="h-6 w-6" />
                        </div>
                        <div className="ml-4 min-w-0 flex-1">
                          <div className="text-sm font-semibold text-gray-900 break-words flex items-center flex-wrap gap-1">
                            <span>{app.name}</span>
                            {app.component && (
                              <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-purple-50 text-purple-700 border border-purple-200">
                                Component: {app.component}
                              </span>
                            )}
                          </div>
                          {!isAppDisabled(app.name) &&
                            getIngressUrls(app.name).length > 0 && (
                              <div className="mt-1 space-y-1">
                                {getIngressUrls(app.name).map((ing, idx) => (
                                  <div key={idx} className="text-xs">
                                    {statuses[app.name]?.ingress?.ready ? (
                                      <a
                                        href={ing.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-blue-600 hover:text-blue-800 hover:underline flex items-center max-w-xs sm:max-w-md truncate"
                                        title={ing.url}
                                      >
                                        <EyeIcon className="h-3 w-3 mr-1 inline-block flex-shrink-0" />
                                        <span className="truncate">
                                          {ing.url}
                                        </span>
                                      </a>
                                    ) : (
                                      <span
                                        className="text-gray-400 flex items-center animate-pulse select-none"
                                        title="Ingress is currently being reconciled and DNS routing allocated by the cluster. This link will activate automatically once ready."
                                      >
                                        <ArrowPathIcon className="h-3 w-3 mr-1 inline-block animate-spin flex-shrink-0" />
                                        Routing ({ing.host})...
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          <div className="text-xs text-gray-400 truncate">
                            Folder: applications/{app.folder || app.name}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex flex-wrap gap-1 max-w-xs">
                        {app.files.map((file) => (
                          <span
                            key={file}
                            className="px-2 py-0.5 bg-gray-100 border border-gray-200 text-gray-600 rounded text-xs font-mono"
                          >
                            {file}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex flex-col space-y-1">
                        <div>{getOverallStatusBadge(app.name)}</div>
                        {(() => {
                          const stats = getVulnerabilityActionStats(app.name);
                          const isDeployed = statuses[app.name]?.deployed;

                          if (!stats.hasReports) {
                            if (isDeployed) {
                              return (
                                <span
                                  className="px-2 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-500 border border-gray-200 flex items-center w-max cursor-pointer hover:bg-gray-200 transition-colors"
                                  onClick={() =>
                                    handleOpenStatusModal(app.name)
                                  }
                                  title="No Trivy vulnerability reports found yet. Scan may be pending or image has not been scanned. Click Manage to view details."
                                >
                                  <ClockIcon className="h-3.5 w-3.5 mr-1 text-gray-400 inline-block" />
                                  No Audit Report
                                </span>
                              );
                            }
                            return null;
                          }

                          if (stats.actionRequiredCount > 0) {
                            if (stats.kevCount > 0) {
                              return (
                                <span
                                  className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-900 border border-purple-300 flex items-center w-max cursor-pointer hover:bg-purple-200 transition-colors shadow-sm"
                                  onClick={() =>
                                    handleOpenStatusModal(app.name)
                                  }
                                  title="Active Known Exploitable Vulnerability (KEV) detected! Click Manage to view details."
                                >
                                  <ShieldExclamationIcon className="h-3.5 w-3.5 mr-1 text-purple-700 animate-pulse inline-block" />
                                  Action Required: KEV ({stats.kevCount})
                                </span>
                              );
                            }
                            if (stats.highEpssCount > 0) {
                              return (
                                <span
                                  className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-300 flex items-center w-max cursor-pointer hover:bg-rose-200 transition-colors shadow-sm"
                                  onClick={() =>
                                    handleOpenStatusModal(app.name)
                                  }
                                  title="High exploit probability (EPSS >= 10%) detected. Click Manage to view details."
                                >
                                  <ExclamationTriangleIcon className="h-3.5 w-3.5 mr-1 text-rose-700 inline-block" />
                                  Action Required: High EPSS (
                                  {stats.highEpssCount})
                                </span>
                              );
                            }
                            return (
                              <span
                                className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 flex items-center w-max cursor-pointer hover:bg-amber-200 transition-colors shadow-sm"
                                onClick={() => handleOpenStatusModal(app.name)}
                                title="Actionable critical/high vulnerabilities with available fixes. Click Manage to view details."
                              >
                                <ExclamationTriangleIcon className="h-3.5 w-3.5 mr-1 text-amber-700 inline-block" />
                                Action Required ({stats.actionRequiredCount})
                              </span>
                            );
                          }

                          return (
                            <span
                              className="px-2 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-600 border border-gray-200 flex items-center w-max cursor-pointer hover:bg-gray-200 transition-colors"
                              onClick={() => handleOpenStatusModal(app.name)}
                              title="Audit Clean: No active KEV or high EPSS exploit risks found. Click Manage to view details."
                            >
                              <ShieldCheckIcon className="h-3.5 w-3.5 mr-1 text-emerald-600 inline-block" />
                              Audit Clean ({stats.totalCount} Low Risk)
                            </span>
                          );
                        })()}
                        {getAppSecurityWarnings(app.name).length > 0 && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 flex items-center w-max cursor-pointer hover:bg-amber-100 transition-colors"
                            onClick={() => handleOpenSecurityModal(app.name)}
                            title="Click to view security compliance issues & auto-fix configuration"
                          >
                            <ExclamationTriangleIcon className="h-3.5 w-3.5 mr-1 text-amber-600 inline-block" />
                            Security Issues (
                            {getAppSecurityWarnings(app.name).length})
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium pr-8">
                      <div className="flex items-center justify-end space-x-3">
                        <button
                          onClick={() => handleOpenStatusModal(app.name)}
                          disabled={isAppDisabled(app.name)}
                          className={`inline-flex items-center ${
                            isAppDisabled(app.name)
                              ? "text-gray-300 cursor-not-allowed"
                              : "text-[#004170] hover:text-[#002f54]"
                          }`}
                          title="Manage Status"
                        >
                          <DocumentMagnifyingGlassIcon className="h-5 w-5 mr-1" />
                          Manage
                        </button>
                        {isAppDisabled(app.name) ? (
                          <button
                            onClick={() =>
                              handleToggleDisableApp(app.name, true)
                            }
                            className="text-green-600 hover:text-green-900 inline-flex items-center"
                            title="Enable Application"
                          >
                            <CheckCircleIcon className="h-4 w-4 mr-1" />
                            Enable
                          </button>
                        ) : (
                          <button
                            onClick={() =>
                              handleToggleDisableApp(app.name, false)
                            }
                            className="text-orange-600 hover:text-orange-900 inline-flex items-center"
                            title="Disable Application"
                          >
                            <XMarkIcon className="h-4 w-4 mr-1" />
                            Disable
                          </button>
                        )}
                        <button
                          onClick={() => handleOpenEditModal(app.name)}
                          className="text-indigo-600 hover:text-indigo-900 inline-flex items-center"
                          title="Edit YAML config"
                        >
                          <PencilIcon className="h-4 w-4 mr-1" />
                          Edit
                        </button>
                        <button
                          onClick={() => handleDeleteApp(app.name)}
                          className="text-red-600 hover:text-red-900 inline-flex items-center"
                          title="Delete Application"
                        >
                          <TrashIcon className="h-4 w-4 mr-1" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 1. Modal: Create / Edit Application */}
      {showFormModal && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto"
          aria-labelledby="modal-title"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex items-end justify-center min-h-screen pt-4 px-4 pb-20 text-center sm:block sm:p-0">
            <div
              className="fixed inset-0 bg-gray-500 bg-opacity-75 transition-opacity"
              onClick={() => setShowFormModal(false)}
            ></div>
            <span
              className="hidden sm:inline-block sm:align-middle sm:h-screen"
              aria-hidden="true"
            >
              &#8203;
            </span>
            <div className="inline-block align-middle bg-white rounded-lg text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-4xl sm:w-full">
              <div className="bg-white px-4 pt-5 pb-4 sm:p-6 sm:pb-4 border-b border-gray-200">
                <div className="flex justify-between items-center">
                  <h3 className="text-lg leading-6 font-bold text-gray-900 flex items-center">
                    <CpuChipIcon className="h-6 w-6 mr-2 text-[#004170]" />
                    {isEditing
                      ? `Edit Application: ${selectedAppName}`
                      : "Deploy New Application"}
                  </h3>
                  <button
                    onClick={() => setShowFormModal(false)}
                    className="text-gray-400 hover:text-gray-500"
                  >
                    <XMarkIcon className="h-6 w-6" />
                  </button>
                </div>
              </div>

              <form onSubmit={handleSaveApplication}>
                <div className="bg-white px-6 py-4">
                  {/* Mode Selector */}
                  {(!isEditing || isParseable) && (
                    <div className="flex justify-between items-center mb-6 border-b border-gray-100 pb-4">
                      <span className="text-sm font-semibold text-gray-700">
                        {isEditing ? "Configuration Mode:" : "Creation Method:"}
                      </span>
                      <div className="relative z-0 inline-flex shadow-sm rounded-md">
                        <button
                          type="button"
                          onClick={() => {
                            setExpertMode(false);
                          }}
                          className={`relative inline-flex items-center px-4 py-2 rounded-l-md border text-sm font-medium ${
                            !expertMode
                              ? "bg-indigo-50 border-indigo-500 text-indigo-700 z-10"
                              : "bg-white border-gray-300 text-gray-700 hover:bg-gray-50"
                          }`}
                        >
                          Guided Form
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setExpertMode(true);
                            if (!isEditing) {
                              syncFormToYaml();
                            }
                          }}
                          className={`relative inline-flex items-center px-4 py-2 rounded-r-md border border-l-0 text-sm font-medium ${
                            expertMode
                              ? "bg-indigo-50 border-indigo-500 text-indigo-700 z-10"
                              : "bg-white border-gray-300 text-gray-700 hover:bg-gray-50"
                          }`}
                        >
                          Expert Mode (YAML)
                        </button>
                      </div>
                    </div>
                  )}

                  {!expertMode ? (
                    /* GUIDED FORM MODE */
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 gap-y-4 gap-x-4 sm:grid-cols-6">
                        <div className="sm:col-span-3">
                          <label className="block text-sm font-medium text-gray-700">
                            Application Name
                          </label>
                          <input
                            type="text"
                            required
                            disabled={isEditing}
                            value={formName}
                            onChange={(e) =>
                              setFormName(
                                e.target.value
                                  .toLowerCase()
                                  .replace(/[^a-z0-9-]/g, "")
                              )
                            }
                            placeholder="e.g. data-analyzer"
                            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-[#004170] focus:border-[#004170] sm:text-sm"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-sm font-medium text-gray-700">
                            Docker Image
                          </label>
                          <input
                            type="text"
                            required
                            value={formImage}
                            onChange={(e) => setFormImage(e.target.value)}
                            placeholder="e.g. ghcr.io/org/image:v1.0.0"
                            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-[#004170] focus:border-[#004170] sm:text-sm"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-sm font-medium text-gray-700">
                            Container Port
                          </label>
                          <input
                            type="number"
                            required
                            value={formPort}
                            onChange={(e) =>
                              setFormPort(Number(e.target.value))
                            }
                            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-[#004170] focus:border-[#004170] sm:text-sm"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-sm font-medium text-gray-700">
                            CPU Limit
                          </label>
                          <input
                            type="text"
                            required
                            value={formCpuLimit}
                            onChange={(e) => setFormCpuLimit(e.target.value)}
                            placeholder="e.g. 1"
                            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-[#004170] focus:border-[#004170] sm:text-sm"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-sm font-medium text-gray-700">
                            Memory Limit
                          </label>
                          <input
                            type="text"
                            required
                            value={formMemLimit}
                            onChange={(e) => setFormMemLimit(e.target.value)}
                            placeholder="e.g. 2Gi"
                            className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-[#004170] focus:border-[#004170] sm:text-sm"
                          />
                        </div>
                      </div>

                      {/* Ephemeral Volume Mounts */}
                      <div className="border-t border-gray-100 pt-4 mt-4">
                        <div className="flex justify-between items-center mb-3">
                          <div>
                            <h4 className="text-sm font-bold text-gray-800">
                              Volume Mounts (Ephemeral / emptyDir Volumes)
                            </h4>
                            <p className="text-xs text-gray-500">
                              Required for read-only root filesystems to store
                              runtime temporary files (e.g. /tmp,
                              /var/cache/nginx)
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setFormVolumes([
                                ...formVolumes,
                                {
                                  name: `vol-${formVolumes.length + 1}`,
                                  mountPath: "/mnt/data"
                                }
                              ])
                            }
                            className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold rounded flex items-center shadow-xs transition-colors"
                          >
                            <PlusIcon className="h-3.5 w-3.5 mr-1" />
                            Add Volume
                          </button>
                        </div>

                        {formVolumes.length === 0 ? (
                          <p className="text-xs text-gray-400 italic">
                            No volume mounts configured.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {formVolumes.map((vol, idx) => (
                              <div
                                key={idx}
                                className="flex items-center space-x-2"
                              >
                                <input
                                  type="text"
                                  placeholder="Volume Name (e.g. tmp-vol)"
                                  value={vol.name}
                                  onChange={(e) => {
                                    const updated = [...formVolumes];
                                    updated[idx].name = e.target.value;
                                    setFormVolumes(updated);
                                  }}
                                  className="w-1/2 text-xs border border-gray-300 rounded-md px-3 py-2 focus:ring-[#004170] focus:border-[#004170] font-mono"
                                />
                                <input
                                  type="text"
                                  placeholder="Mount Path (e.g. /tmp)"
                                  value={vol.mountPath}
                                  onChange={(e) => {
                                    const updated = [...formVolumes];
                                    updated[idx].mountPath = e.target.value;
                                    setFormVolumes(updated);
                                  }}
                                  className="w-1/2 text-xs border border-gray-300 rounded-md px-3 py-2 focus:ring-[#004170] focus:border-[#004170] font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFormVolumes(
                                      formVolumes.filter((_, i) => i !== idx)
                                    )
                                  }
                                  className="text-gray-400 hover:text-red-600 p-1.5 rounded"
                                  title="Remove Volume Mount"
                                >
                                  <TrashIcon className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* EOXHub Integrations */}
                      <div className="border-t border-gray-100 pt-4 mt-4">
                        <h4 className="text-sm font-bold text-gray-800 mb-3">
                          EOXHub Portal Configuration
                        </h4>
                        <div className="grid grid-cols-1 gap-y-4 gap-x-4 sm:grid-cols-6">
                          <div className="sm:col-span-6">
                            <label className="block text-sm font-medium text-gray-700">
                              Human Readable Service Name
                            </label>
                            <input
                              type="text"
                              value={annServiceName}
                              onChange={(e) =>
                                setAnnServiceName(e.target.value)
                              }
                              placeholder="e.g. Science Dashboard Tool"
                              className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-2 px-3 focus:outline-none focus:ring-[#004170] focus:border-[#004170] sm:text-sm"
                            />
                          </div>

                          <div className="sm:col-span-3 flex items-center">
                            <input
                              id="annAllowAnon"
                              type="checkbox"
                              checked={annAllowAnon}
                              onChange={(e) =>
                                setAnnAllowAnon(e.target.checked)
                              }
                              className="h-4 w-4 text-[#004170] focus:ring-[#004170] border-gray-300 rounded"
                            />
                            <label
                              htmlFor="annAllowAnon"
                              className="ml-2 block text-sm font-medium text-gray-700"
                            >
                              Allow Anonymous Access (Public API)
                            </label>
                          </div>

                          <div className="sm:col-span-3 flex items-center">
                            <input
                              id="annStopUnused"
                              type="checkbox"
                              checked={annStopUnused}
                              onChange={(e) =>
                                setAnnStopUnused(e.target.checked)
                              }
                              className="h-4 w-4 text-[#004170] focus:ring-[#004170] border-gray-300 rounded"
                            />
                            <label
                              htmlFor="annStopUnused"
                              className="ml-2 block text-sm font-medium text-gray-700"
                            >
                              Auto-Stop when unused (Gateway scale-to-zero)
                            </label>
                          </div>
                        </div>
                      </div>

                      {/* Ingress Toggle */}
                      {config?.allowPublicIngress && (
                        <div className="border-t border-gray-100 pt-4 mt-4">
                          <div className="flex items-center">
                            <input
                              id="formIsPublic"
                              type="checkbox"
                              checked={formIsPublic}
                              onChange={(e) =>
                                setFormIsPublic(e.target.checked)
                              }
                              className="h-4 w-4 text-[#004170] focus:ring-[#004170] border-gray-300 rounded"
                            />
                            <label
                              htmlFor="formIsPublic"
                              className="ml-2 block text-sm font-medium text-gray-700"
                            >
                              Expose Publicly via Ingress (Creates ingress.yaml)
                            </label>
                          </div>
                        </div>
                      )}

                      {/* Environment Variables */}
                      <div className="border-t border-gray-100 pt-4 mt-4">
                        <div className="flex justify-between items-center mb-2">
                          <label className="block text-sm font-medium text-gray-700">
                            Environment Variables
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setFormEnv([...formEnv, { key: "", value: "" }])
                            }
                            className="inline-flex items-center px-2 py-1 border border-gray-300 shadow-sm text-xs font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none"
                          >
                            <PlusIcon className="h-3 w-3 mr-1 text-gray-500" />
                            Add
                          </button>
                        </div>
                        {formEnv.length === 0 ? (
                          <p className="text-xs text-gray-400 italic">
                            No environment variables defined.
                          </p>
                        ) : (
                          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                            {formEnv.map((env, idx) => (
                              <div
                                key={idx}
                                className="flex items-center space-x-2"
                              >
                                <input
                                  type="text"
                                  value={env.key}
                                  onChange={(e) => {
                                    const updated = [...formEnv];
                                    updated[idx].key = e.target.value
                                      .toUpperCase()
                                      .replace(/[^A-Z0-9_]/g, "");
                                    setFormEnv(updated);
                                  }}
                                  placeholder="KEY"
                                  className="block w-1/2 border border-gray-300 rounded-md shadow-sm py-1.5 px-3 focus:outline-none focus:ring-[#004170] focus:border-[#004170] sm:text-sm"
                                />
                                <input
                                  type="text"
                                  value={env.value}
                                  onChange={(e) => {
                                    const updated = [...formEnv];
                                    updated[idx].value = e.target.value;
                                    setFormEnv(updated);
                                  }}
                                  placeholder="Value"
                                  className="block w-1/2 border border-gray-300 rounded-md shadow-sm py-1.5 px-3 focus:outline-none focus:ring-[#004170] focus:border-[#004170] sm:text-sm"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFormEnv(
                                      formEnv.filter((_, i) => i !== idx)
                                    )
                                  }
                                  className="text-red-500 hover:text-red-700 p-1"
                                >
                                  <TrashIcon className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Command / Arguments */}
                      <div className="border-t border-gray-100 pt-4 mt-4">
                        <label className="block text-sm font-medium text-gray-700 mb-2">
                          Container Start Command
                        </label>
                        <div
                          className="border border-gray-300 rounded-md overflow-hidden"
                          style={{ height: "120px" }}
                        >
                          <Editor
                            height="100%"
                            language="shell"
                            theme="vs-light"
                            value={formCommand}
                            onChange={(val) => setFormCommand(val || "")}
                            options={{
                              minimap: { enabled: false },
                              lineNumbers: "off",
                              glyphMargin: false,
                              folding: false,
                              lineDecorationsWidth: 0,
                              lineNumbersMinChars: 0,
                              fontSize: 13,
                              wordWrap: "on"
                            }}
                          />
                        </div>
                        <p className="mt-1 text-xs text-gray-400">
                          Enter any startup command. Multi-line commands will
                          run as a shell script using `/bin/sh -c`.
                        </p>
                      </div>
                    </div>
                  ) : (
                    /* EXPERT MODE (YAML EDITOR) */
                    <div>
                      {/* Tabs */}
                      <div className="flex border-b border-gray-200 mb-4">
                        <button
                          type="button"
                          onClick={() => setActiveYamlTab("deployment")}
                          className={`py-2 px-4 border-b-2 font-medium text-sm transition-colors ${
                            activeYamlTab === "deployment"
                              ? "border-indigo-500 text-indigo-600"
                              : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
                          }`}
                        >
                          deployment.yaml
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveYamlTab("service")}
                          className={`py-2 px-4 border-b-2 font-medium text-sm transition-colors ${
                            activeYamlTab === "service"
                              ? "border-indigo-500 text-indigo-600"
                              : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
                          }`}
                        >
                          service.yaml
                        </button>
                        {config?.allowPublicIngress && (
                          <button
                            type="button"
                            onClick={() => setActiveYamlTab("ingress")}
                            className={`py-2 px-4 border-b-2 font-medium text-sm transition-colors ${
                              activeYamlTab === "ingress"
                                ? "border-indigo-500 text-indigo-600"
                                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
                            }`}
                          >
                            ingress.yaml
                          </button>
                        )}
                      </div>

                      {/* Code Editors */}
                      <div
                        className="border border-gray-300 rounded-md overflow-hidden"
                        style={{ height: "400px" }}
                      >
                        {activeYamlTab === "deployment" && (
                          <Editor
                            height="100%"
                            language="yaml"
                            theme="vs-light"
                            value={yamlDeployment}
                            onChange={(val) => setYamlDeployment(val || "")}
                            options={{
                              minimap: { enabled: false },
                              fontSize: 13
                            }}
                          />
                        )}
                        {activeYamlTab === "service" && (
                          <Editor
                            height="100%"
                            language="yaml"
                            theme="vs-light"
                            value={yamlService}
                            onChange={(val) => setYamlService(val || "")}
                            options={{
                              minimap: { enabled: false },
                              fontSize: 13
                            }}
                          />
                        )}
                        {activeYamlTab === "ingress" && (
                          <Editor
                            height="100%"
                            language="yaml"
                            theme="vs-light"
                            value={yamlIngress}
                            onChange={(val) => setYamlIngress(val || "")}
                            options={{
                              minimap: { enabled: false },
                              fontSize: 13
                            }}
                          />
                        )}
                      </div>
                      <p className="mt-2 text-xs text-gray-400">
                        * Note: Metadata namespace, app labeling, and
                        matchSelectors are strictly validated and injected on
                        the server side to ensure safety and isolation in{" "}
                        {config?.defaults.namespace || "the workspace"}.
                      </p>
                    </div>
                  )}
                </div>

                <div className="bg-gray-50 px-4 py-3 sm:px-6 sm:flex sm:flex-row-reverse border-t border-gray-200">
                  <button
                    type="submit"
                    className="w-full inline-flex justify-center rounded-md border border-transparent shadow-sm px-4 py-2 bg-[#004170] text-base font-medium text-white hover:bg-[#002f54] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#004170] sm:ml-3 sm:w-auto sm:text-sm"
                  >
                    Save & Deploy (Commit)
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFormModal(false)}
                    className="mt-3 w-full inline-flex justify-center rounded-md border border-gray-300 shadow-sm px-4 py-2 bg-white text-base font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 sm:mt-0 sm:ml-3 sm:w-auto sm:text-sm"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* 2. Modal: Status & Pod Management */}
      {showStatusModal && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto"
          aria-labelledby="modal-title"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex items-end justify-center min-h-screen pt-4 px-4 pb-20 text-center sm:block sm:p-0">
            <div
              className="fixed inset-0 bg-gray-500 bg-opacity-75 transition-opacity"
              onClick={() => setShowStatusModal(false)}
            ></div>
            <span
              className="hidden sm:inline-block sm:align-middle sm:h-screen"
              aria-hidden="true"
            >
              &#8203;
            </span>
            <div className="inline-block align-middle bg-white rounded-lg text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-3xl sm:w-full">
              <div className="bg-white px-4 pt-5 pb-4 sm:p-6 sm:pb-4 border-b border-gray-200">
                <div className="flex justify-between items-center">
                  <h3 className="text-lg leading-6 font-bold text-gray-900 flex items-center">
                    <DocumentMagnifyingGlassIcon className="h-6 w-6 mr-2 text-[#004170]" />
                    Application Status: {selectedAppName}
                  </h3>
                  <button
                    onClick={() => setShowStatusModal(false)}
                    className="text-gray-400 hover:text-gray-500"
                  >
                    <XMarkIcon className="h-6 w-6" />
                  </button>
                </div>
              </div>

              <div className="bg-white px-6 py-4 space-y-6">
                {/* Namespace Misconfiguration Warning */}
                {statuses[selectedAppName]?.namespaceWarning && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-md flex items-start text-xs text-amber-900">
                    <ExclamationTriangleIcon className="h-5 w-5 text-amber-500 mr-2 flex-shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-amber-900">
                        Namespace Misconfiguration Warning
                      </div>
                      <div className="mt-0.5 text-amber-800 leading-relaxed">
                        The manifest specifies namespace{" "}
                        <code className="bg-amber-100 px-1.5 py-0.5 rounded font-mono font-bold">
                          {
                            statuses[selectedAppName].namespaceWarning!
                              .configured
                          }
                        </code>
                        , but the target workspace namespace is{" "}
                        <code className="bg-amber-100 px-1.5 py-0.5 rounded font-mono font-bold">
                          {statuses[selectedAppName].namespaceWarning!.expected}
                        </code>
                        . Please update or remove{" "}
                        <code className="bg-amber-100 px-1.5 py-0.5 rounded font-mono">
                          metadata.namespace
                        </code>{" "}
                        in deployment.yaml.
                      </div>
                    </div>
                  </div>
                )}

                {/* 1. K8s Controller Sync Check */}
                <div>
                  <h4 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-2 mb-3">
                    Reconciliation Status
                  </h4>
                  {statuses[selectedAppName] ? (
                    statuses[selectedAppName].deployed ? (
                      <div className="p-3 bg-green-50 border border-green-200 rounded-md flex items-start">
                        <CheckCircleIcon className="h-5 w-5 text-green-500 mr-2 flex-shrink-0 mt-0.5" />
                        <div>
                          <div className="text-sm font-semibold text-green-800">
                            Deployment Active
                          </div>
                          <div className="text-xs text-green-600 mt-0.5">
                            Kubernetes resources successfully created. Ready
                            replicas:{" "}
                            {statuses[selectedAppName].deployment
                              ?.readyReplicas || 0}{" "}
                            /{" "}
                            {statuses[selectedAppName].deployment?.replicas ||
                              0}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 bg-yellow-50 border border-yellow-200 rounded-md flex items-start">
                        <ExclamationTriangleIcon className="h-5 w-5 text-yellow-500 mr-2 flex-shrink-0 mt-0.5" />
                        <div>
                          <div className="text-sm font-semibold text-yellow-800">
                            Synchronizing...
                          </div>
                          <div className="text-xs text-yellow-600 mt-0.5">
                            Git changes pushed. Waiting for the cluster GitOps
                            operator (Argo CD or flux) to synchronize files.
                          </div>
                        </div>
                      </div>
                    )
                  ) : (
                    <div className="p-3 bg-gray-50 border border-gray-200 rounded-md text-sm text-gray-500">
                      Loading synchronization status...
                    </div>
                  )}
                </div>

                {/* 2. Reconciliation Issues / Deployment Conditions */}
                {statuses[selectedAppName]?.deployment?.conditions &&
                  (statuses[selectedAppName]?.deployment?.conditions?.length ??
                    0) > 0 && (
                    <div>
                      <h4 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-2 mb-3">
                        System Warnings / Conditions
                      </h4>
                      <div className="space-y-1.5">
                        {statuses[selectedAppName]?.deployment?.conditions?.map(
                          (cond: any, idx: any) => {
                            const isIssue =
                              cond.status === "False" ||
                              cond.type === "ReplicaFailure";
                            return (
                              <div
                                key={idx}
                                className={`p-2.5 rounded text-xs border ${
                                  isIssue
                                    ? "bg-red-50 border-red-200 text-red-700"
                                    : "bg-gray-50 border-gray-200 text-gray-600"
                                }`}
                              >
                                <span className="font-semibold">
                                  {cond.type}
                                </span>{" "}
                                ({cond.status}): {cond.message}
                              </div>
                            );
                          }
                        )}
                      </div>
                    </div>
                  )}

                {/* 3. Pods List */}
                <div className="mb-6">
                  <h4 className="text-sm font-bold text-gray-800 border-b border-gray-100 pb-2 mb-3">
                    Active Pods & Logs
                  </h4>
                  {statuses[selectedAppName]?.pods &&
                  statuses[selectedAppName].pods.length > 0 ? (
                    <div className="space-y-3">
                      {statuses[selectedAppName].pods.map((pod) => (
                        <div
                          key={pod.name}
                          className="p-3 border border-gray-200 rounded-md flex items-center justify-between hover:bg-gray-50 transition-colors"
                        >
                          <div>
                            <div className="text-sm font-semibold text-gray-900 font-mono">
                              {pod.name}
                            </div>
                            <div className="flex items-center space-x-3 mt-1.5 text-xs text-gray-500">
                              <span>
                                Phase:{" "}
                                <span
                                  className={`font-semibold ${pod.phase === "Running" ? "text-green-600" : "text-yellow-600"}`}
                                >
                                  {pod.phase}
                                </span>
                              </span>
                              <span>&bull;</span>
                              <span>
                                Restarts:{" "}
                                <span className="font-semibold text-gray-700">
                                  {pod.restarts}
                                </span>
                              </span>
                              <span>&bull;</span>
                              <span>
                                Age:{" "}
                                {pod.age
                                  ? new Date(pod.age).toLocaleString()
                                  : "Unknown"}
                              </span>
                            </div>
                            {pod.containerStatus &&
                              pod.containerStatus.length > 0 && (
                                <div className="mt-2 space-y-1">
                                  {pod.containerStatus.map((c: any) => {
                                    if (c.state?.waiting) {
                                      return (
                                        <div
                                          key={c.name}
                                          className="p-2 bg-red-50 border border-red-100 rounded text-xs text-red-700 flex flex-col space-y-0.5"
                                        >
                                          <div className="font-semibold flex items-center">
                                            <span className="w-1.5 h-1.5 bg-red-500 rounded-full mr-1.5 inline-block"></span>
                                            Container "{c.name}" Error:{" "}
                                            {c.state.waiting.reason}
                                          </div>
                                          {c.state.waiting.message && (
                                            <div className="text-red-600 pl-3 italic font-mono break-all">
                                              {c.state.waiting.message}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    }
                                    return null;
                                  })}
                                </div>
                              )}

                            {pod.lastWarning && (
                              <div className="mt-2 p-2.5 bg-red-50/90 border border-red-200 rounded text-xs text-red-800 space-y-1">
                                <div className="font-bold flex items-center text-red-900">
                                  <ExclamationTriangleIcon className="h-4 w-4 mr-1.5 text-red-600 flex-shrink-0" />
                                  Kubernetes Event Warning
                                </div>
                                <div className="text-red-700 font-mono text-[11px] leading-relaxed break-words bg-white/70 p-2 rounded border border-red-100 select-text">
                                  {pod.lastWarning}
                                </div>
                              </div>
                            )}
                          </div>
                          <div className="flex space-x-2">
                            <button
                              onClick={() => handleViewLogs(pod.name)}
                              className="inline-flex items-center px-2.5 py-1.5 border border-gray-300 shadow-sm text-xs font-medium rounded text-gray-700 bg-white hover:bg-gray-50 focus:outline-none"
                            >
                              <EyeIcon className="h-4 w-4 mr-1 text-gray-500" />
                              View Logs
                            </button>
                            <button
                              onClick={() => handlePodRestart(pod.name)}
                              className="inline-flex items-center px-2.5 py-1.5 border border-red-300 text-xs font-medium rounded text-red-700 bg-white hover:bg-red-50 focus:outline-none"
                            >
                              <ArrowPathIcon className="h-4 w-4 mr-1 text-red-500" />
                              Restart
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center p-6 border border-dashed border-gray-300 rounded-md text-sm text-gray-500">
                      No active pods found. The service might be shut down or
                      syncing.
                    </div>
                  )}
                </div>

                {/* 4. Container Security & Vulnerability Auditing */}
                <div>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-gray-100 pb-2 mb-3 gap-2">
                    <h4 className="text-sm font-bold text-gray-800 flex items-center">
                      <ShieldExclamationIcon className="h-4 w-4 mr-1.5 text-[#004170]" />
                      Container Security Audit Overview
                    </h4>
                    {statuses[selectedAppName]?.vulnerabilities &&
                      statuses[selectedAppName].vulnerabilities!.length > 0 && (
                        <div className="flex items-center space-x-1.5 bg-gray-100 p-1 rounded-lg text-xs font-medium text-gray-600">
                          <button
                            type="button"
                            onClick={() => setVulnFilterOnlyAction(true)}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                              vulnFilterOnlyAction
                                ? "bg-white text-indigo-700 shadow-sm"
                                : "hover:text-gray-900"
                            }`}
                          >
                            Action Required Only (
                            {
                              getVulnerabilityActionStats(selectedAppName)
                                .actionRequiredCount
                            }
                            )
                          </button>
                          <button
                            type="button"
                            onClick={() => setVulnFilterOnlyAction(false)}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                              !vulnFilterOnlyAction
                                ? "bg-white text-indigo-700 shadow-sm"
                                : "hover:text-gray-900"
                            }`}
                          >
                            All Audited CVEs (
                            {
                              getVulnerabilityActionStats(selectedAppName)
                                .totalCount
                            }
                            )
                          </button>
                        </div>
                      )}
                  </div>

                  {statuses[selectedAppName]?.vulnerabilities &&
                  statuses[selectedAppName].vulnerabilities!.length > 0 ? (
                    <div className="space-y-4">
                      {/* Overview Summary Dashboard Cards */}
                      {(() => {
                        const stats =
                          getVulnerabilityActionStats(selectedAppName);
                        return (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <div
                              className={`p-3 rounded-lg border flex flex-col justify-between ${
                                stats.actionRequiredCount > 0
                                  ? "bg-rose-50/70 border-rose-200 text-rose-900"
                                  : "bg-emerald-50/70 border-emerald-200 text-emerald-900"
                              }`}
                            >
                              <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">
                                Action Required
                              </div>
                              <div className="text-2xl font-extrabold my-1">
                                {stats.actionRequiredCount}
                              </div>
                              <div className="text-[10px] opacity-75">
                                {stats.actionRequiredCount > 0
                                  ? "KEV, EPSS ≥10%, or fixable Critical/High"
                                  : "No immediate threats flagged"}
                              </div>
                            </div>

                            <div
                              className={`p-3 rounded-lg border flex flex-col justify-between ${
                                stats.kevCount > 0
                                  ? "bg-purple-50/80 border-purple-200 text-purple-900"
                                  : "bg-gray-50 border-gray-200 text-gray-700"
                              }`}
                            >
                              <div className="text-[11px] font-bold uppercase tracking-wider opacity-80 flex items-center">
                                {stats.kevCount > 0 && (
                                  <span className="w-2 h-2 rounded-full bg-purple-600 mr-1 animate-ping" />
                                )}
                                Active KEV Exploits
                              </div>
                              <div className="text-2xl font-extrabold my-1">
                                {stats.kevCount}
                              </div>
                              <div className="text-[10px] opacity-75">
                                CISA Known Exploitable
                              </div>
                            </div>

                            <div
                              className={`p-3 rounded-lg border flex flex-col justify-between ${
                                stats.highEpssCount > 0
                                  ? "bg-amber-50/80 border-amber-200 text-amber-900"
                                  : "bg-gray-50 border-gray-200 text-gray-700"
                              }`}
                            >
                              <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">
                                High EPSS Score
                              </div>
                              <div className="text-2xl font-extrabold my-1">
                                {stats.highEpssCount}
                              </div>
                              <div className="text-[10px] opacity-75">
                                Exploit Probability ≥ 10%
                              </div>
                            </div>

                            <div
                              className={`p-3 rounded-lg border flex flex-col justify-between ${
                                stats.fixableCount > 0
                                  ? "bg-blue-50/80 border-blue-200 text-blue-900"
                                  : "bg-gray-50 border-gray-200 text-gray-700"
                              }`}
                            >
                              <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">
                                Fixable Patches
                              </div>
                              <div className="text-2xl font-extrabold my-1">
                                {stats.fixableCount}
                              </div>
                              <div className="text-[10px] opacity-75">
                                Upstream fix available
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Per-Container Reports */}
                      {statuses[selectedAppName].vulnerabilities!.map(
                        (vuln, idx) => {
                          const s = vuln.summary || ({} as any);
                          const allVulns = vuln.topVulnerabilities || [];
                          const displayedVulns = vulnFilterOnlyAction
                            ? allVulns.filter((v: any) => v.actionRequired)
                            : allVulns;

                          const containerActionCount =
                            s.actionRequiredCount ??
                            allVulns.filter((v: any) => v.actionRequired)
                              .length;

                          return (
                            <div
                              key={idx}
                              className="p-4 border border-gray-200 rounded-lg bg-white shadow-sm"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-3 pb-2 border-b border-gray-100">
                                <span className="text-sm font-semibold text-gray-900 flex items-center">
                                  <span className="w-2.5 h-2.5 bg-indigo-600 rounded-full mr-2"></span>
                                  Container:{" "}
                                  <span className="font-mono ml-1.5 text-gray-800">
                                    {vuln.container}
                                  </span>
                                </span>
                                {containerActionCount > 0 ? (
                                  <span className="px-2.5 py-0.5 mt-1 sm:mt-0 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-200 flex items-center w-max">
                                    <ExclamationTriangleIcon className="h-3.5 w-3.5 mr-1 text-rose-600" />
                                    {containerActionCount} Action Required
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-0.5 mt-1 sm:mt-0 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center w-max">
                                    <ShieldCheckIcon className="h-4 w-4 mr-1 text-emerald-600" />
                                    No Action Required (
                                    {s.totalCount || allVulns.length} CVEs)
                                  </span>
                                )}
                              </div>

                              {/* Severities grid */}
                              <div className="grid grid-cols-4 gap-2 mb-3 text-center">
                                <div className="p-1.5 bg-red-50 rounded border border-red-100">
                                  <div className="text-xs font-bold text-red-800">
                                    {s.criticalCount || 0}
                                  </div>
                                  <div className="text-[9px] uppercase font-bold tracking-wider text-red-600">
                                    Critical
                                  </div>
                                </div>
                                <div className="p-1.5 bg-orange-50 rounded border border-orange-100">
                                  <div className="text-xs font-bold text-orange-800">
                                    {s.highCount || 0}
                                  </div>
                                  <div className="text-[9px] uppercase font-bold tracking-wider text-orange-600">
                                    High
                                  </div>
                                </div>
                                <div className="p-1.5 bg-yellow-50 rounded border border-yellow-100">
                                  <div className="text-xs font-bold text-yellow-800">
                                    {s.mediumCount || 0}
                                  </div>
                                  <div className="text-[9px] uppercase font-bold tracking-wider text-yellow-600">
                                    Medium
                                  </div>
                                </div>
                                <div className="p-1.5 bg-blue-50 rounded border border-blue-100">
                                  <div className="text-xs font-bold text-blue-800">
                                    {s.lowCount || 0}
                                  </div>
                                  <div className="text-[9px] uppercase font-bold tracking-wider text-blue-600">
                                    Low
                                  </div>
                                </div>
                              </div>

                              {/* Vulnerability List */}
                              {displayedVulns.length > 0 ? (
                                <div className="divide-y divide-gray-100 border border-gray-100 rounded-md bg-gray-50/50 max-h-64 overflow-y-auto px-2">
                                  {displayedVulns.map(
                                    (v: any, vIdx: number) => {
                                      return (
                                        <div
                                          key={vIdx}
                                          className="py-2.5 space-y-1 text-xs"
                                        >
                                          <div className="flex items-center justify-between flex-wrap gap-1.5">
                                            <div className="flex items-center space-x-1.5 flex-wrap gap-y-1">
                                              <span
                                                className={`px-1.5 py-0.5 text-[9px] font-bold rounded ${
                                                  v.severity === "CRITICAL"
                                                    ? "bg-red-100 text-red-800"
                                                    : v.severity === "HIGH"
                                                      ? "bg-orange-100 text-orange-800"
                                                      : v.severity === "MEDIUM"
                                                        ? "bg-yellow-100 text-yellow-800"
                                                        : "bg-blue-100 text-blue-800"
                                                }`}
                                              >
                                                {v.severity}
                                              </span>

                                              {v.link ? (
                                                <a
                                                  href={v.link}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  className="font-bold text-indigo-700 hover:underline"
                                                >
                                                  {v.id}
                                                </a>
                                              ) : (
                                                <span className="font-bold text-gray-800">
                                                  {v.id}
                                                </span>
                                              )}

                                              {/* KEV Badge */}
                                              {v.isKev && (
                                                <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-purple-100 text-purple-800 border border-purple-200 flex items-center">
                                                  🔥 CISA KEV (Active Exploit)
                                                </span>
                                              )}

                                              {/* EPSS Badge */}
                                              {v.epssScore !== null &&
                                                v.epssScore !== undefined && (
                                                  <span
                                                    className={`px-1.5 py-0.5 text-[9px] font-bold rounded border ${
                                                      v.epssScore >= 0.1
                                                        ? "bg-rose-100 text-rose-800 border-rose-200"
                                                        : "bg-gray-100 text-gray-600 border-gray-200"
                                                    }`}
                                                    title={`EPSS prediction score: ${(
                                                      v.epssScore * 100
                                                    ).toFixed(
                                                      1
                                                    )}% likelihood of exploit`}
                                                  >
                                                    📈 EPSS:{" "}
                                                    {v.epssPercentage ||
                                                      `${(
                                                        v.epssScore * 100
                                                      ).toFixed(1)}%`}
                                                  </span>
                                                )}

                                              {/* Fix Badge */}
                                              {v.isFixable ? (
                                                <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                                                  ✓ Fix: {v.fixedVersion}
                                                </span>
                                              ) : (
                                                <span className="px-1.5 py-0.5 text-[9px] font-medium rounded bg-gray-100 text-gray-500">
                                                  No Fix
                                                </span>
                                              )}
                                            </div>

                                            {/* Action Reason Tag */}
                                            {v.actionRequired &&
                                              v.actionReason && (
                                                <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-amber-50 text-amber-800 border border-amber-200">
                                                  ⚡ {v.actionReason}
                                                </span>
                                              )}
                                          </div>

                                          <div className="text-gray-600 font-mono text-[11px] flex flex-wrap justify-between">
                                            <span>
                                              Package:{" "}
                                              <strong className="text-gray-900">
                                                {v.pkg}
                                              </strong>{" "}
                                              ({v.installedVersion})
                                            </span>
                                            {v.fixedVersion && (
                                              <span className="text-emerald-700 font-semibold">
                                                Remediation: Upgrade to{" "}
                                                {v.fixedVersion}
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    }
                                  )}
                                </div>
                              ) : (
                                <div className="p-3 bg-gray-50 border border-gray-200 rounded-md text-xs text-gray-500 text-center italic">
                                  {vulnFilterOnlyAction
                                    ? "No Action Required items detected in this container image. Toggle 'All Audited CVEs' to view low-risk informational reports."
                                    : "No vulnerabilities reported for this container."}
                                </div>
                              )}
                            </div>
                          );
                        }
                      )}
                    </div>
                  ) : (
                    <div className="p-3 bg-gray-50 border border-gray-200 rounded-md text-xs text-gray-500 italic">
                      No vulnerability reports found in this namespace. Workload
                      vulnerability reporting is supported out-of-the-box in
                      clusters running the Trivy Operator.
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-gray-50 px-4 py-3 sm:px-6 sm:flex sm:flex-row-reverse border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setShowStatusModal(false)}
                  className="w-full inline-flex justify-center rounded-md border border-gray-300 shadow-sm px-4 py-2 bg-white text-base font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 sm:w-auto sm:text-sm"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. Modal: Logs Viewer */}
      {showLogModal && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto"
          aria-labelledby="modal-title"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex items-end justify-center min-h-screen pt-4 px-4 pb-20 text-center sm:block sm:p-0">
            <div
              className="fixed inset-0 bg-gray-500 bg-opacity-75 transition-opacity"
              onClick={() => setShowLogModal(false)}
            ></div>
            <span
              className="hidden sm:inline-block sm:align-middle sm:h-screen"
              aria-hidden="true"
            >
              &#8203;
            </span>
            <div className="inline-block align-middle bg-gray-900 rounded-lg text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-5xl sm:w-full">
              <div className="bg-gray-800 px-4 py-3 border-b border-gray-700 flex justify-between items-center">
                <div className="flex items-center text-gray-200">
                  <ArrowPathIcon
                    className={`h-5 w-5 mr-2 text-indigo-400 ${logsLoading ? "animate-spin" : ""}`}
                  />
                  <span className="text-sm font-semibold">
                    Pod Logs:{" "}
                    <span className="font-mono text-xs">{logPodName}</span>
                  </span>
                </div>
                <div className="flex items-center space-x-3">
                  <button
                    onClick={() => handleViewLogs(logPodName)}
                    className="p-1 text-gray-400 hover:text-white"
                    title="Refresh logs"
                  >
                    <ArrowPathIcon className="h-5 w-5" />
                  </button>
                  <button
                    onClick={() => setShowLogModal(false)}
                    className="text-gray-400 hover:text-white"
                  >
                    <XMarkIcon className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="p-4 bg-gray-950" style={{ height: "450px" }}>
                <pre className="h-full overflow-y-auto text-xs text-green-400 font-mono p-3 bg-gray-950 rounded whitespace-pre-wrap select-text">
                  {logsText}
                </pre>
              </div>

              <div className="bg-gray-800 px-4 py-3 sm:flex sm:flex-row-reverse border-t border-gray-700">
                <button
                  type="button"
                  onClick={() => setShowLogModal(false)}
                  className="w-full inline-flex justify-center rounded-md border border-gray-700 shadow-sm px-4 py-2 bg-gray-700 text-xs font-medium text-gray-200 hover:bg-gray-600 sm:w-auto"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. Modal: Security Warnings Confirmation */}
      {showWarningModal && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto"
          aria-labelledby="modal-title"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex items-end justify-center min-h-screen pt-4 px-4 pb-20 text-center sm:block sm:p-0">
            <div
              className="fixed inset-0 bg-gray-500 bg-opacity-75 transition-opacity"
              onClick={() => setShowWarningModal(false)}
            ></div>
            <span
              className="hidden sm:inline-block sm:align-middle sm:h-screen"
              aria-hidden="true"
            >
              &#8203;
            </span>
            <div className="inline-block align-middle bg-white rounded-lg text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-lg sm:w-full">
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 bg-amber-50 border-b border-amber-100">
                <h3 className="text-base font-bold text-amber-800 flex items-center">
                  <ExclamationTriangleIcon className="h-5 w-5 mr-2 text-amber-600" />
                  Deployment Security Warnings
                </h3>
                <button
                  onClick={() => setShowWarningModal(false)}
                  className="text-amber-500 hover:text-amber-700"
                >
                  <XMarkIcon className="h-5 w-5" />
                </button>
              </div>

              {/* Body */}
              <div className="px-6 py-5 bg-white space-y-4 text-sm text-gray-700">
                <p className="text-sm font-medium text-gray-800">
                  The deployment specification for{" "}
                  <span className="font-bold">
                    {pendingSaveParams?.appName}
                  </span>{" "}
                  deviates from recommended security standards:
                </p>
                <ul className="space-y-2 text-xs bg-amber-50/50 p-3 rounded-lg border border-amber-200/60 max-h-60 overflow-y-auto">
                  {securityWarnings.map((warn) => (
                    <li
                      key={warn.id}
                      className="flex items-center justify-between p-2 rounded bg-white border border-amber-200/80 shadow-2xs"
                    >
                      <div className="flex items-start text-amber-900 pr-2">
                        <span className="mr-2 text-amber-600 font-bold">•</span>
                        <span>{warn.message}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleFixSpecificIssueInModal(warn.id)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded transition-colors flex-shrink-0 flex items-center"
                      >
                        <CheckCircleIcon className="h-3.5 w-3.5 mr-1 text-blue-600 inline-block" />
                        Fix
                      </button>
                    </li>
                  ))}
                </ul>

                <label className="flex items-start space-x-3 mt-4 p-2.5 bg-gray-50 border border-gray-200 rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ignoreWarningsChecked}
                    onChange={(e) => setIgnoreWarningsChecked(e.target.checked)}
                    className="h-4 w-4 mt-0.5 text-[#004170] focus:ring-[#004170] border-gray-300 rounded"
                  />
                  <span className="text-xs text-gray-600 leading-normal">
                    Do not warn me again for this application. (Writes an ignore
                    annotation to the deployment metadata).
                  </span>
                </label>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between px-6 py-4 bg-gray-50 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => {
                    setShowWarningModal(false);
                    setExpertMode(true);
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors shadow-sm"
                >
                  Review YAML
                </button>
                <div className="flex space-x-2">
                  <button
                    type="button"
                    onClick={handleAutoFixInModal}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors shadow-sm flex items-center"
                  >
                    <CheckCircleIcon className="h-4 w-4 mr-1" />
                    Auto-Fix & Deploy
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAnywayClick}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-amber-600 rounded-md hover:bg-amber-700 transition-colors shadow-sm"
                  >
                    Save Anyway
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. Modal: Overview Security Details & Auto-Fix */}
      {showSecurityOverviewModal && selectedSecurityAppName && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto"
          aria-labelledby="modal-title"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex items-end justify-center min-h-screen pt-4 px-4 pb-20 text-center sm:block sm:p-0">
            <div
              className="fixed inset-0 bg-gray-500 bg-opacity-75 transition-opacity"
              onClick={() => setShowSecurityOverviewModal(false)}
            ></div>
            <span
              className="hidden sm:inline-block sm:align-middle sm:h-screen"
              aria-hidden="true"
            >
              &#8203;
            </span>
            <div className="inline-block align-middle bg-white rounded-lg text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-lg sm:w-full">
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 bg-amber-50 border-b border-amber-100">
                <h3 className="text-base font-bold text-amber-800 flex items-center">
                  <ExclamationTriangleIcon className="h-5 w-5 mr-2 text-amber-600" />
                  Security Configuration Issues
                </h3>
                <button
                  onClick={() => setShowSecurityOverviewModal(false)}
                  className="text-amber-500 hover:text-amber-700"
                >
                  <XMarkIcon className="h-5 w-5" />
                </button>
              </div>

              {/* Body */}
              <div className="px-6 py-5 bg-white space-y-4 text-sm text-gray-700">
                <p className="text-sm font-medium text-gray-800">
                  Application{" "}
                  <span className="font-bold">{selectedSecurityAppName}</span>{" "}
                  has the following security compliance issues:
                </p>
                <ul className="space-y-2 text-xs bg-amber-50/50 p-3 rounded-lg border border-amber-200/60 max-h-60 overflow-y-auto">
                  {getAppSecurityWarnings(selectedSecurityAppName).map(
                    (warn) => (
                      <li
                        key={warn.id}
                        className="flex items-center justify-between p-2 rounded bg-white border border-amber-200/80 shadow-2xs"
                      >
                        <div className="flex items-start text-amber-900 pr-2">
                          <span className="mr-2 text-amber-600 font-bold">
                            •
                          </span>
                          <span>{warn.message}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleFixSpecificIssueForApp(
                              selectedSecurityAppName,
                              warn.id
                            )
                          }
                          className="px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded transition-colors flex-shrink-0 flex items-center"
                        >
                          <CheckCircleIcon className="h-3.5 w-3.5 mr-1 text-blue-600 inline-block" />
                          Fix
                        </button>
                      </li>
                    )
                  )}
                </ul>

                <p className="text-xs text-gray-500 leading-relaxed bg-blue-50/60 p-3 rounded-lg border border-blue-100">
                  💡 Use the{" "}
                  <span className="font-semibold text-blue-900">Fix</span>{" "}
                  button next to any issue to resolve it individually, or click{" "}
                  <span className="font-semibold text-blue-900">
                    Fix All & Deploy
                  </span>{" "}
                  to apply all security fixes at once.
                </p>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between px-6 py-4 bg-gray-50 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => {
                    setShowSecurityOverviewModal(false);
                    handleOpenEditModal(selectedSecurityAppName);
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors shadow-sm"
                >
                  Edit Manually
                </button>
                <div className="flex space-x-2">
                  <button
                    type="button"
                    onClick={() => setShowSecurityOverviewModal(false)}
                    className="px-3.5 py-2 text-xs font-medium text-gray-600 hover:text-gray-800"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAutoFixForApp(selectedSecurityAppName)}
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors shadow-sm flex items-center"
                  >
                    <CheckCircleIcon className="h-4 w-4 mr-1.5" />
                    Fix All & Deploy
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ApplicationsView;
