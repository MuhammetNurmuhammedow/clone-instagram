// Axios instance with auth interceptors
import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import { useAuthStore } from "@/store/authStore";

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

export const getWsBase = (): string => {
  const base = getApiBase();
  if (base.startsWith("https://")) {
    return `wss://${base.slice("https://".length)}`;
  }
  if (base.startsWith("http://")) {
    return `ws://${base.slice("http://".length)}`;
  }
  return base;
};

export const resolveMediaUrl = (path: string | undefined | null): string => {
  if (!path) return "";
  // Normalise Windows path separators that may come from older DB rows
  let url = path.replace(/\\/g, "/");
  if (typeof window !== "undefined") {
    // If running from phone or non-localhost, rewrite localhost:8000 to actual host
    if (url.includes("localhost:8000") || url.includes("127.0.0.1:8000")) {
      const currentHost = window.location.hostname;
      url = url.replace(/localhost:8000|127\.0\.0\.1:8000/, `${currentHost}:8000`);
    }
  }
  return url;
};

export const readStoredToken = (key: "accessToken" | "refreshToken"): string | null => {
  if (typeof window === "undefined") return null;
  const direct = localStorage.getItem(key === "accessToken" ? "access_token" : "refresh_token");
  if (direct) return direct;
  try {
    const stored = localStorage.getItem("auth-storage");
    if (stored) return JSON.parse(stored)?.state?.[key] ?? null;
  } catch {}
  return null;
};

export const api = axios.create({
  baseURL: `${API_BASE}/api/v1`,
  headers: { "Content-Type": "application/json" },
  timeout: 30000,
});

// Request interceptor: attach access token & fix FormData Content-Type
api.interceptors.request.use((config) => {
  const token = readStoredToken("accessToken");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  // When sending FormData, remove Content-Type so browser sets boundary automatically
  if (config.data instanceof FormData) {
    delete config.headers["Content-Type"];
  }

  return config;
});

// Single in-flight refresh request shared by all concurrent 401s.
// Refresh tokens are rotated (one-time use) on the backend, so firing several
// refresh calls in parallel would revoke each other and log the user out.
let refreshPromise: Promise<string> | null = null;

export const refreshAccessToken = (): Promise<string> => {
  if (!refreshPromise) {
    const refreshToken = readStoredToken("refreshToken");
    if (!refreshToken) return Promise.reject(new Error("No refresh token"));

    refreshPromise = axios
      .post(`${API_BASE}/api/v1/auth/refresh`, { refresh_token: refreshToken })
      .then(({ data }) => {
        // Keeps localStorage AND the persisted zustand store in sync
        useAuthStore.getState().setTokens(data.access_token, data.refresh_token);
        return data.access_token as string;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
};

// Response interceptor: auto-refresh on 401
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
    const isAuthCall = original?.url?.includes("/auth/");

    if (error.response?.status === 401 && original && !original._retry && !isAuthCall) {
      original._retry = true;
      if (readStoredToken("refreshToken")) {
        try {
          const newAccess = await refreshAccessToken();
          original.headers.Authorization = `Bearer ${newAccess}`;
          return api(original);
        } catch {
          // Refresh failed → session is over
          useAuthStore.getState().logout();
        }
      }
    }
    return Promise.reject(error);
  }
);

export default api;
