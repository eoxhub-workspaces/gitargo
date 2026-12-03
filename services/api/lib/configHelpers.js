// Helper to safely parse JSON strings from environment, stripping trailing commas
const parseEnvJson = (envVal, defaultVal) => {
  if (!envVal) return defaultVal;
  try {
    // Strip trailing commas from end of string as well as JSON arrays/objects to make it robust against typos
    let cleanStr = envVal.trim().replace(/,+$/, "");
    let prev;
    do {
      prev = cleanStr;
      cleanStr = cleanStr.replace(/,(\s*[\]}])/g, "$1");
    } while (cleanStr !== prev);
    return JSON.parse(cleanStr);
  } catch (e) {
    console.error(`Failed to parse JSON env value, using default:`, e.message);
    return defaultVal;
  }
};

module.exports = {
  parseEnvJson
};
