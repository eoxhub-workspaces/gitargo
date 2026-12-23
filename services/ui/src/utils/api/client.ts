import axios from "axios";

declare const process: { env: Record<string, string | undefined> };

export const api = axios.create({
  withCredentials: true
});

api.interceptors.request.use((config) => {
  const isDev = process.env.NODE_ENV === "development";
  const basePath = window.BASE_PATH || "";

  config.baseURL = isDev ? "http://localhost:3000/api" : `${basePath}/api`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config as any;
    const isGet = !config?.method || config.method.toLowerCase() === "get";
    const status = error.response?.status;
    const isTransient =
      !error.response || status === 502 || status === 503 || status === 504;

    // Automatically retry transient network / gateway errors for idempotent GET requests
    if (config && isGet && isTransient) {
      config.__retryCount = config.__retryCount || 0;
      const MAX_RETRIES = 3;

      if (config.__retryCount < MAX_RETRIES) {
        config.__retryCount += 1;
        const delayMs = Math.min(
          1000 * Math.pow(2, config.__retryCount - 1),
          3000
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        return api(config);
      }
    }

    if (error.response && error.response.status === 401) {
      if (window.location.pathname.endsWith("/login")) {
        return Promise.reject(error);
      }

      const isDev = process.env.NODE_ENV === "development";
      const basePath = window.BASE_PATH || "";

      if (isDev) {
        window.location.href = "http://localhost:3000/login";
      } else {
        const loginUrl = `${basePath}/login`.replace(/\/+/g, "/");
        window.location.href = loginUrl.startsWith("/")
          ? loginUrl
          : `/${loginUrl}`;
      }
    }
    return Promise.reject(error);
  }
);
