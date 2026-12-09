import axios from "axios";
import toast from "react-hot-toast";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  withCredentials: true,
});

const STATE_CHANGING_METHODS = new Set(["post", "put", "patch", "delete"]);

let cachedCsrfToken = "";
let csrfTokenRequest = null;
let onApiErrorCallback = null;
let refreshPromise = null;

export const setApiErrorHandler = (fn) => {
  onApiErrorCallback = fn;
};

export const resolveAvatarUrl = (avatar) => {
  if (typeof avatar !== "string" || !avatar.startsWith("/api/users/")) {
    return avatar;
  }
  return new URL(avatar, new URL(api.defaults.baseURL).origin).toString();
};

const readCsrfCookie = () => {
  if (typeof document === "undefined") return "";
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith("pricelens_csrf="));
  return match ? decodeURIComponent(match.split("=")[1] || "") : "";
};

export const initializeCsrfToken = async () => {
  const cookieToken = readCsrfCookie();
  if (cookieToken) {
    cachedCsrfToken = cookieToken;
    return cookieToken;
  }

  if (!csrfTokenRequest) {
    csrfTokenRequest = api
      .get("/auth/csrf-token")
      .then(({ data }) => {
        const token = data?.csrfToken;
        if (typeof token !== "string" || !token) {
          throw new Error("CSRF token endpoint returned no token");
        }
        cachedCsrfToken = token;
        return token;
      })
      .finally(() => {
        csrfTokenRequest = null;
      });
  }

  return csrfTokenRequest;
};

api.interceptors.request.use(
  async (config) => {
    const method = (config.method || "get").toLowerCase();
    if (STATE_CHANGING_METHODS.has(method)) {
      const csrfToken =
        readCsrfCookie() || cachedCsrfToken || (await initializeCsrfToken());
      config.headers = config.headers || {};
      config.headers["X-CSRF-Token"] = csrfToken;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error?.config;
    const status = error?.response?.status;
    const reqUrl = String(originalRequest?.url || "");

    const isAuthRoute =
      reqUrl.includes("/auth/login") ||
      reqUrl.includes("/auth/register") ||
      reqUrl.includes("/auth/refresh") ||
      reqUrl.includes("/auth/logout") ||
      reqUrl.includes("/auth/mfa/verify-login");

    if (status === 403) {
      const code = error?.response?.data?.code;
      if (
        code === "MFA_ENROLLMENT_REQUIRED" ||
        code === "MFA_SETUP_REQUIRED"
      ) {
        onApiErrorCallback?.(error);
      } else {
        toast.error(error?.response?.data?.message || "You are not authorized.");
      }
    }

    if (
      status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.skipAuthRefresh &&
      !isAuthRoute
    ) {
      originalRequest._retry = true;
      try {
        if (!refreshPromise) {
          refreshPromise = api.post("/auth/refresh").finally(() => {
            refreshPromise = null;
          });
        }
        await refreshPromise;
        return api(originalRequest);
      } catch {
        onApiErrorCallback?.(error);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
