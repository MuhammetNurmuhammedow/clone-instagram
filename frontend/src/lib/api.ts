// Axios instance with auth interceptors
import axios from "axios";

export const getApiBase = (): string => {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
  }
  if (typeof window !== "undefined") {
    // If running frontend on dev port 3000, backend is on port 8000 of same hostname (localhost or LAN IP)
    if (window.location.port === "3000") {
      return `${window.location.protocol}//${window.location.hostname}:8000`;
    }
    // In production or reverse proxy environments
    return `${window.location.protocol}//${window.location.host}`;
  }
  return "http://localhost:8000";
};

export const API_BASE = getApiBase();

export const resolveMediaUrl = (path: string | undefined | null): string => {
  if (!path) return "";
  if (typeof window !== "undefined") {
    // If running from phone or non-localhost, rewrite localhost:8000 to actual host
    if (path.includes("localhost:8000") || path.includes("127.0.0.1:8000")) {
      const currentHost = window.location.hostname;
      return path.replace(/localhost:8000|127\.0\.0\.1:8000/, `${currentHost}:8000`);
    }
    // Relative media path: can use relative or absolute
    if (path.startsWith("/media/")) {
      return path;
    }
  }
  return path;
};

export const api = axios.create({
  baseURL: `${API_BASE}/api/v1`,
  headers: { "Content-Type": "application/json" },
  timeout: 30000,
});

// Request interceptor: attach access token & fix FormData Content-Type
api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    let token = localStorage.getItem("access_token");
    if (!token) {
      try {
        const stored = localStorage.getItem("auth-storage");
        if (stored) {
          const parsed = JSON.parse(stored);
          token = parsed?.state?.accessToken;
        }
      } catch {}
    }
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }

  // When sending FormData, remove Content-Type so browser sets boundary automatically
  if (config.data instanceof FormData) {
    delete config.headers["Content-Type"];
  }

  return config;
});

// Response interceptor: auto-refresh on 401
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true;
      let refreshToken = localStorage.getItem("refresh_token");
      if (!refreshToken) {
        try {
          const stored = localStorage.getItem("auth-storage");
          if (stored) {
            const parsed = JSON.parse(stored);
            refreshToken = parsed?.state?.refreshToken;
          }
        } catch {}
      }

      if (refreshToken) {
        try {
          const { data } = await axios.post(`${API_BASE}/api/v1/auth/refresh`, {
            refresh_token: refreshToken,
          });
          localStorage.setItem("access_token", data.access_token);
          localStorage.setItem("refresh_token", data.refresh_token);
          original.headers.Authorization = `Bearer ${data.access_token}`;
          return api(original);
        } catch {
          localStorage.removeItem("access_token");
          localStorage.removeItem("refresh_token");
          localStorage.removeItem("auth-storage");
          window.location.href = "/login";
        }
      }
    }
    return Promise.reject(error);
  }
);

export default api;
