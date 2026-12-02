const eoapiPlugin = require('./eoapiPlugin');
const matomoPlugin = require('./matomoPlugin');
const workspaceUiPlugin = require('./workspaceUiPlugin');

// Registry of application analytics plugins
const plugins = [
  eoapiPlugin,
  matomoPlugin,
  workspaceUiPlugin
];

/**
 * Registers an application analytics plugin.
 * @param {Object} plugin 
 */
function registerPlugin(plugin) {
  if (!plugin || !plugin.name || typeof plugin.extractMetrics !== 'function') {
    throw new Error('Plugin must define a name and an extractMetrics function.');
  }
  const existingIdx = plugins.findIndex(p => p.name === plugin.name);
  if (existingIdx >= 0) {
    plugins[existingIdx] = plugin;
  } else {
    plugins.push(plugin);
  }
}

/**
 * Returns all registered plugins.
 */
function getPlugins() {
  return [...plugins];
}

module.exports = {
  plugins,
  registerPlugin,
  getPlugins
};
