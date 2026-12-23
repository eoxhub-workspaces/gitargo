const YAML = require("yaml");

function getUsername(req) {
  if (!req) return null;
  let rawUser = null;
  if (req.user) {
    rawUser =
      req.user.preferred_username ||
      req.user.nickname ||
      req.user.name ||
      req.user.email ||
      req.user.sub ||
      req.user.username ||
      req.user.upn ||
      req.user.unique_name;
  }
  if (!rawUser && req.headers && typeof req.headers === "object") {
    rawUser =
      req.headers["x-authentik-username"] ||
      req.headers["x-preferred-username"] ||
      req.headers["x-user-claim-preferred-username"] ||
      req.headers["x-auth-request-preferred-username"] ||
      req.headers["x-auth-request-user"] ||
      req.headers["x-auth-request-email"] ||
      req.headers["x-forwarded-preferred-username"] ||
      req.headers["x-forwarded-user"] ||
      req.headers["x-forwarded-email"] ||
      req.headers["x-oauth2-proxy-user"] ||
      req.headers["x-oauth2-proxy-email"] ||
      req.headers["x-remote-user"] ||
      req.headers["x-user"] ||
      req.headers["x-username"] ||
      req.headers["remote-user"];
  }
  return rawUser ? String(rawUser).trim() : null;
}

function getCandidateUsernames(req) {
  const usernames = new Set();
  const primary = getUsername(req);
  if (primary) {
    usernames.add(primary);
    usernames.add(primary.toLowerCase());
    if (primary.includes("@")) {
      const shortName = primary.split("@")[0];
      usernames.add(shortName);
      usernames.add(shortName.toLowerCase());
    }
  }

  if (req.user) {
    [
      "preferred_username",
      "nickname",
      "name",
      "email",
      "sub",
      "username",
      "upn",
      "unique_name",
    ].forEach((k) => {
      const val = req.user[k];
      if (val && typeof val === "string") {
        usernames.add(val);
        usernames.add(val.toLowerCase());
        if (val.includes("@")) {
          const s = val.split("@")[0];
          usernames.add(s);
          usernames.add(s.toLowerCase());
        }
      }
    });
  }

  if (req.headers && typeof req.headers === "object") {
    [
      "x-authentik-username",
      "x-preferred-username",
      "x-user-claim-preferred-username",
      "x-auth-request-preferred-username",
      "x-auth-request-user",
      "x-auth-request-email",
      "x-forwarded-preferred-username",
      "x-forwarded-user",
      "x-forwarded-email",
      "x-oauth2-proxy-user",
      "x-oauth2-proxy-email",
      "x-remote-user",
      "x-user",
      "x-username",
      "remote-user",
    ].forEach((h) => {
      const val = req.headers[h];
      if (val && typeof val === "string") {
        usernames.add(val);
        usernames.add(val.toLowerCase());
        if (val.includes("@")) {
          const s = val.split("@")[0];
          usernames.add(s);
          usernames.add(s.toLowerCase());
        }
      }
    });
  }

  return Array.from(usernames);
}

function getGitLabPath(virtualPath, req = null, envConfig = {}) {
  if (!virtualPath) return "";
  let pathStr = Array.isArray(virtualPath)
    ? virtualPath.join("/")
    : String(virtualPath);
  let cleanVirtualPath = pathStr.replace(/^\//, "").replace(/\.\.\//g, "");

  const { GITLAB_WORKFLOWS_PATH, MULTI_TENANT_MODE } = envConfig;
  let basePath = "";
  if (GITLAB_WORKFLOWS_PATH && GITLAB_WORKFLOWS_PATH !== ".") {
    basePath = GITLAB_WORKFLOWS_PATH.replace(/\/$/, "").replace(/^\//, "");
  }

  if (MULTI_TENANT_MODE) {
    const user = getUsername(req);
    if (user) {
      basePath = basePath ? `${basePath}/${user}` : user;
    }
  }

  if (!basePath) return cleanVirtualPath;

  if (
    cleanVirtualPath.startsWith(`${basePath}/`) ||
    cleanVirtualPath === basePath
  ) {
    return cleanVirtualPath;
  }

  return `${basePath}/${cleanVirtualPath}`;
}

function getGitLabPackagesPath(virtualPath, req = null, envConfig = {}) {
  if (!virtualPath) return "";
  let pathStr = Array.isArray(virtualPath)
    ? virtualPath.join("/")
    : String(virtualPath);
  let cleanVirtualPath = pathStr.replace(/^\//, "").replace(/\.\.\//g, "");

  const { GITLAB_PACKAGES_PATH = "packages", MULTI_TENANT_MODE } = envConfig;
  let basePath = GITLAB_PACKAGES_PATH.replace(/\/$/, "").replace(/^\//, "");

  if (MULTI_TENANT_MODE) {
    const user = getUsername(req);
    if (user) {
      basePath = `${basePath}/${user}`;
    }
  }

  if (!basePath) return cleanVirtualPath;

  if (
    cleanVirtualPath.startsWith(`${basePath}/`) ||
    cleanVirtualPath === basePath
  ) {
    return cleanVirtualPath;
  }

  return `${basePath}/${cleanVirtualPath}`;
}

function getVirtualPath(req, multiTenantMode = false) {
  const raw =
    req.params[0] ||
    (Array.isArray(req.params.path)
      ? req.params.path.join("/")
      : String(req.params.path || ""));
  let virtualPath = raw;
  try {
    virtualPath = decodeURIComponent(raw);
  } catch (e) {
    virtualPath = raw;
  }
  if (multiTenantMode) {
    const username = getUsername(req);
    if (username && !virtualPath.startsWith(`workflows/${username}/`)) {
      virtualPath = `workflows/${username}/${virtualPath.replace(/^workflows\//, "")}`;
    }
  }
  return virtualPath;
}

function parseAppFilename(filename) {
  const match = filename.match(
    /^(?:(.*)[-._])?(deployment|service|ingress)\.ya?ml$/i,
  );
  if (!match) return null;
  const comp = match[1] ? match[1].trim().toLowerCase() : "";
  const type = match[2].toLowerCase();
  return { comp, type };
}

function resolveAppLocation(appName) {
  if (!appName) return { folder: "", prefix: "" };
  const parts = appName.split("/");
  if (parts.length >= 2) {
    return {
      folder: parts[0],
      prefix: parts.slice(1).join("/"),
    };
  }
  return {
    folder: appName,
    prefix: "",
  };
}

function getAppFilename(prefix, type) {
  if (!prefix) return `${type}.yaml`;
  return `${prefix}-${type}.yaml`;
}

function validateAndSanitizeAppYaml(appName, content, fileType, options = {}) {
  const allowPublicIngress =
    options.allowPublicIngress ?? process.env.ALLOW_PUBLIC_INGRESS !== "false";
  const enforcedNamespace =
    options.enforcedNamespace || process.env.ARGO_NAMESPACE || "default";

  const documents = content
    .split("---")
    .map((doc) => doc.trim())
    .filter(Boolean);
  if (documents.length === 0) {
    throw new Error(`Empty YAML content for ${fileType}.yaml`);
  }

  const sanitizedDocs = documents.map((docStr) => {
    const lines = docStr.split("\n").filter((l) => l.trim().length > 0);
    const isDocDisabled =
      lines.length > 0 && lines.every((line) => line.trim().startsWith("#"));
    if (isDocDisabled) {
      return docStr;
    }

    const parsed = YAML.parse(docStr);
    if (!parsed || typeof parsed !== "object") {
      throw new Error(`Invalid YAML document format in ${fileType}.yaml`);
    }

    if (!parsed.metadata) parsed.metadata = {};
    parsed.metadata.namespace = enforcedNamespace;

    if (!parsed.metadata.labels) parsed.metadata.labels = {};
    parsed.metadata.labels["app.kubernetes.io/service"] = appName;

    if (fileType === "deployment" && parsed.kind === "Deployment") {
      if (!parsed.spec) parsed.spec = {};
      if (!parsed.spec.selector) parsed.spec.selector = {};
      if (!parsed.spec.selector.matchLabels)
        parsed.spec.selector.matchLabels = {};
      parsed.spec.selector.matchLabels["app.kubernetes.io/service"] = appName;

      if (!parsed.spec.template) parsed.spec.template = {};
      if (!parsed.spec.template.metadata) parsed.spec.template.metadata = {};
      if (!parsed.spec.template.metadata.labels)
        parsed.spec.template.metadata.labels = {};
      parsed.spec.template.metadata.labels["app.kubernetes.io/service"] =
        appName;
    }

    if (fileType === "service" && parsed.kind === "Service") {
      if (!parsed.spec) parsed.spec = {};
      if (!parsed.spec.selector) parsed.spec.selector = {};
      parsed.spec.selector["app.kubernetes.io/service"] = appName;
    }

    if (fileType === "ingress" && parsed.kind === "Ingress") {
      if (!allowPublicIngress) {
        throw new Error("Ingress creation is disabled by administrator.");
      }
      if (parsed.spec?.rules) {
        for (const rule of parsed.spec.rules) {
          if (rule.http?.paths) {
            for (const p of rule.http.paths) {
              if (
                p.backend?.service?.name &&
                p.backend.service.name !== appName
              ) {
                p.backend.service.name = appName;
              }
            }
          }
        }
      }
    }

    return YAML.stringify(parsed);
  });

  return sanitizedDocs.join("\n---\n");
}

/**
 * Extracts all user group paths, roles, and subgroup leaves from token claims and headers.
 * E.g. ["/hub-test-ws1/admin"] -> { groups: ["/hub-test-ws1/admin"], subgroups: ["admin"] }
 */
function getUserGroupsAndSubgroups(req) {
  const rawGroups = [];

  // 1. From decoded JWT claims if present
  if (req && req.user) {
    const claimKeys = [
      "groups",
      "roles",
      "subgroups",
      "subgroup",
      "user_groups",
      "workspace_groups",
      "workspace_roles",
    ];
    for (const k of claimKeys) {
      const val = req.user[k];
      if (Array.isArray(val)) rawGroups.push(...val);
      else if (typeof val === "string") rawGroups.push(...val.split(","));
    }

    if (req.user.realm_access && Array.isArray(req.user.realm_access.roles)) {
      rawGroups.push(...req.user.realm_access.roles);
    }
    if (
      req.user.resource_access &&
      typeof req.user.resource_access === "object"
    ) {
      Object.values(req.user.resource_access).forEach((clientObj) => {
        if (clientObj && Array.isArray(clientObj.roles))
          rawGroups.push(...clientObj.roles);
      });
    }
  }

  // 2. From proxy/gateway headers if present
  if (req && req.headers && typeof req.headers === "object") {
    const headerKeys = [
      "x-auth-request-groups",
      "x-forwarded-groups",
      "x-oauth2-proxy-groups",
      "x-user-groups",
      "x-workspace-groups",
      "x-workspace-group",
      "x-auth-request-group",
      "x-forwarded-group",
      "x-oauth2-proxy-group",
      "x-authentik-groups",
      "x-groups",
      "x-subgroups",
      "x-subgroup",
      "x-auth-request-subgroups",
      "x-auth-request-subgroup",
      "x-eoxhub-groups",
      "x-eoxhub-subgroups",
      "x-eoxhub-role",
    ];
    for (const h of headerKeys) {
      const val = req.headers[h];
      if (val) {
        if (typeof val === "string") {
          const trimmed = val.trim();
          if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
            try {
              const arr = JSON.parse(trimmed);
              if (Array.isArray(arr)) {
                rawGroups.push(...arr);
                continue;
              }
            } catch {}
          }
          rawGroups.push(...trimmed.split(","));
        } else if (Array.isArray(val)) {
          rawGroups.push(...val);
        }
      }
    }
  }

  const cleanGroups = [];
  const subgroups = new Set();

  for (const item of rawGroups) {
    if (!item || typeof item !== "string") continue;
    let trimmed = item.trim();
    if (!trimmed) continue;

    try {
      if (trimmed.includes("%2f") || trimmed.includes("%2F")) {
        trimmed = decodeURIComponent(trimmed);
      }
    } catch {}

    cleanGroups.push(trimmed);

    // Parse path segments (e.g. "/hub-test-ws1/admin" -> ['hub-test-ws1', 'admin'])
    const segments = trimmed
      .replace(/\\/g, "/")
      .split("/")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (segments.length >= 2) {
      // The subgroup is the leaf (or subsequent elements) in the path
      subgroups.add(segments[segments.length - 1]);
    } else if (segments.length === 1) {
      // Top-level or flat role (e.g. "admin")
      subgroups.add(segments[0]);
    }
  }

  return {
    groups: cleanGroups,
    subgroups: Array.from(subgroups),
  };
}

/**
 * Returns the configured allowed subgroups for Operations dashboard.
 * Defaults to OPERATIONS_ALLOWED_SUBGROUP -> DASHBOARD_ALLOWED_SUBGROUP -> 'admin'.
 */
function getAllowedOperationsSubgroups() {
  const envVal =
    process.env.OPERATIONS_ALLOWED_SUBGROUPS ||
    process.env.OPERATIONS_ALLOWED_SUBGROUP ||
    process.env.DASHBOARD_ALLOWED_SUBGROUPS ||
    process.env.DASHBOARD_ALLOWED_SUBGROUP ||
    "admin";
  return envVal
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Returns the configured allowed subgroups for Analytics dashboard.
 * Defaults to ANALYTICS_ALLOWED_SUBGROUP -> DASHBOARD_ALLOWED_SUBGROUP -> 'admin'.
 */
function getAllowedAnalyticsSubgroups() {
  const envVal =
    process.env.ANALYTICS_ALLOWED_SUBGROUPS ||
    process.env.ANALYTICS_ALLOWED_SUBGROUP ||
    process.env.DASHBOARD_ALLOWED_SUBGROUPS ||
    process.env.DASHBOARD_ALLOWED_SUBGROUP ||
    "admin";
  return envVal
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Returns the configured allowed subgroups for Operations & Analytics dashboards.
 * Defaults to ['admin'].
 */
function getAllowedDashboardSubgroups() {
  return Array.from(
    new Set([
      ...getAllowedOperationsSubgroups(),
      ...getAllowedAnalyticsSubgroups(),
    ]),
  );
}

/**
 * Checks whether the request has subgroup access to Operations dashboard.
 */
function hasOperationsSubgroupAccess(req) {
  if (process.env.DISABLE_DASHBOARD_AUTH === "true") {
    return true;
  }
  const allowed = getAllowedOperationsSubgroups();
  const { subgroups } = getUserGroupsAndSubgroups(req);
  return allowed.some((a) => subgroups.includes(a));
}

/**
 * Checks whether the request has subgroup access to Analytics dashboard.
 */
function hasAnalyticsSubgroupAccess(req) {
  if (process.env.DISABLE_DASHBOARD_AUTH === "true") {
    return true;
  }
  const allowed = getAllowedAnalyticsSubgroups();
  const { subgroups } = getUserGroupsAndSubgroups(req);
  return allowed.some((a) => subgroups.includes(a));
}

/**
 * Checks whether the request has any of the allowed dashboard subgroups.
 */
function hasDashboardSubgroupAccess(req) {
  if (process.env.DISABLE_DASHBOARD_AUTH === "true") {
    return true;
  }
  return hasOperationsSubgroupAccess(req) || hasAnalyticsSubgroupAccess(req);
}

module.exports = {
  getUsername,
  getCandidateUsernames,
  getGitLabPath,
  getGitLabPackagesPath,
  getVirtualPath,
  parseAppFilename,
  resolveAppLocation,
  getAppFilename,
  validateAndSanitizeAppYaml,
  getUserGroupsAndSubgroups,
  getAllowedDashboardSubgroups,
  getAllowedOperationsSubgroups,
  getAllowedAnalyticsSubgroups,
  hasDashboardSubgroupAccess,
  hasOperationsSubgroupAccess,
  hasAnalyticsSubgroupAccess,
};
