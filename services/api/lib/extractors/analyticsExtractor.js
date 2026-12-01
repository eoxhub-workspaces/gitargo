const { getPlugins } = require('../plugins');

/**
 * Extracts analytics metrics for all registered application plugins in the target namespace.
 */
async function extractAnalyticsMetrics(namespace, options = {}) {
  const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
  const plugins = getPlugins();
  const allRecords = [];

  for (const plugin of plugins) {
    try {
      const records = await plugin.extractMetrics(targetNamespace, options);
      if (Array.isArray(records)) {
        allRecords.push(...records);
      }
    } catch (err) {
      console.warn(`[ANALYTICS] Plugin "${plugin.name}" error:`, err.message);
    }
  }

  return allRecords;
}

module.exports = {
  extractAnalyticsMetrics
};
