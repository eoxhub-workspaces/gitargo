const test = require("node:test");
const assert = require("node:assert");
const {
  getUsername,
  getCandidateUsernames,
  getVirtualPath,
  getGitLabPath,
  validateAndSanitizeAppYaml,
  getUserGroupsAndSubgroups,
  getAllowedDashboardSubgroups,
  hasDashboardSubgroupAccess,
} = require("./authHelpers");

test("getUsername extracts username from user object or headers", () => {
  const req1 = { user: { preferred_username: "alice" } };
  assert.strictEqual(getUsername(req1), "alice");

  const req2 = { headers: { "x-remote-user": "bob@example.com" } };
  assert.strictEqual(getUsername(req2), "bob@example.com");

  assert.strictEqual(getUsername(null), null);
});

test("getCandidateUsernames returns list of username variations", () => {
  const req = { user: { preferred_username: "charlie@domain.com" } };
  const candidates = getCandidateUsernames(req);
  assert(candidates.includes("charlie@domain.com"));
  assert(candidates.includes("charlie"));
});

test("getVirtualPath formats virtual path correctly in multi-tenant mode", () => {
  const req = {
    user: { preferred_username: "dave" },
    params: { 0: "my-workflow.yaml" },
  };
  const vPath = getVirtualPath(req, true);
  assert.strictEqual(vPath, "workflows/dave/my-workflow.yaml");
});

test("getGitLabPath prevents duplicate path prefixing when virtualPath already contains user folder", () => {
  const req = { user: { preferred_username: "dave" } };
  const envConfig = {
    GITLAB_WORKFLOWS_PATH: "workflows",
    MULTI_TENANT_MODE: true,
  };
  const vp = "workflows/dave/my-workflow.yaml";
  const filePath = getGitLabPath(vp, req, envConfig);
  assert.strictEqual(filePath, "workflows/dave/my-workflow.yaml");
});

test("validateAndSanitizeAppYaml validates and enforces metadata for deployment and service", () => {
  const inputDeployment = `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: test-app
spec:
  replicas: 1
  template:
    spec:
      containers:
        - name: app
          image: nginx
`;
  const sanitized = validateAndSanitizeAppYaml(
    "test-app",
    inputDeployment,
    "deployment",
    { enforcedNamespace: "my-ns" },
  );
  assert(sanitized.includes("namespace: my-ns"));
  assert(sanitized.includes("app.kubernetes.io/service: test-app"));
});

test("getUserGroupsAndSubgroups correctly parses Keycloak group paths into subgroup leaves", () => {
  const req1 = {
    user: {
      groups: ["/hub-test-ws1/admin", "/hub-test-ws1/developer"],
      roles: ["viewer"],
    },
  };
  const parsed1 = getUserGroupsAndSubgroups(req1);
  assert.ok(parsed1.subgroups.includes("admin"));
  assert.ok(parsed1.subgroups.includes("developer"));
  assert.ok(parsed1.subgroups.includes("viewer"));

  const req2 = {
    headers: {
      "x-auth-request-groups": "/workspace-xyz/operator, /flat-admin",
    },
  };
  const parsed2 = getUserGroupsAndSubgroups(req2);
  assert.ok(parsed2.subgroups.includes("operator"));
  assert.ok(parsed2.subgroups.includes("flat-admin"));
});

test("hasDashboardSubgroupAccess enforces subgroup authorization defaulting to admin", () => {
  const origEnv = process.env.DASHBOARD_ALLOWED_SUBGROUPS;
  delete process.env.DASHBOARD_ALLOWED_SUBGROUPS;
  delete process.env.DASHBOARD_ALLOWED_SUBGROUP;

  try {
    // Admin user should be authorized
    const adminReq = {
      user: { groups: ["/hub-test-ws1/admin"] },
    };
    assert.strictEqual(hasDashboardSubgroupAccess(adminReq), true);

    // Developer user should be denied
    const devReq = {
      user: { groups: ["/hub-test-ws1/developer"] },
    };
    assert.strictEqual(hasDashboardSubgroupAccess(devReq), false);

    // Custom subgroup configuration (e.g. operator)
    process.env.DASHBOARD_ALLOWED_SUBGROUP = "operator, admin";
    const opReq = {
      user: { groups: ["/hub-test-ws1/operator"] },
    };
    assert.strictEqual(hasDashboardSubgroupAccess(opReq), true);
    assert.strictEqual(hasDashboardSubgroupAccess(devReq), false);
  } finally {
    if (origEnv) process.env.DASHBOARD_ALLOWED_SUBGROUPS = origEnv;
    else {
      delete process.env.DASHBOARD_ALLOWED_SUBGROUPS;
      delete process.env.DASHBOARD_ALLOWED_SUBGROUP;
    }
  }
});

test("hasOperationsSubgroupAccess and hasAnalyticsSubgroupAccess allow separate subgroup configuration", () => {
  const origOps = process.env.OPERATIONS_ALLOWED_SUBGROUP;
  const origAna = process.env.ANALYTICS_ALLOWED_SUBGROUP;

  process.env.OPERATIONS_ALLOWED_SUBGROUP = "operator";
  process.env.ANALYTICS_ALLOWED_SUBGROUP = "analyst";

  try {
    const operatorReq = { user: { groups: ["/hub-test-ws1/operator"] } };
    const analystReq = { user: { groups: ["/hub-test-ws1/analyst"] } };
    const devReq = { user: { groups: ["/hub-test-ws1/developer"] } };

    const {
      hasOperationsSubgroupAccess,
      hasAnalyticsSubgroupAccess,
    } = require("./authHelpers");

    // Operator can access operations, but not analytics
    assert.strictEqual(hasOperationsSubgroupAccess(operatorReq), true);
    assert.strictEqual(hasAnalyticsSubgroupAccess(operatorReq), false);

    // Analyst can access analytics, but not operations
    assert.strictEqual(hasAnalyticsSubgroupAccess(analystReq), true);
    assert.strictEqual(hasOperationsSubgroupAccess(analystReq), false);

    // Developer cannot access either
    assert.strictEqual(hasOperationsSubgroupAccess(devReq), false);
    assert.strictEqual(hasAnalyticsSubgroupAccess(devReq), false);
  } finally {
    if (origOps) process.env.OPERATIONS_ALLOWED_SUBGROUP = origOps;
    else delete process.env.OPERATIONS_ALLOWED_SUBGROUP;
    if (origAna) process.env.ANALYTICS_ALLOWED_SUBGROUP = origAna;
    else delete process.env.ANALYTICS_ALLOWED_SUBGROUP;
  }
});
