import { QueryClient } from "@tanstack/react-query";
import axios, { AxiosError, AxiosRequestConfig } from "axios";
import Cookies from "js-cookie";

interface ErrorResponseData {
	error: string;
	success: boolean;
}

export type LogoutReason = "expired" | "user" | "forced" | "unknown";

const nodeEnv = process.env.NODE_ENV;

// In production, route through Vercel's "/api" rewrite so httpOnly cookies are first-party
const baseURL =
	nodeEnv === "production"
		? "/api"
		: (process.env.NEXT_PUBLIC_API_BASE_URL_LOCAL ??
			process.env.NEXT_PUBLIC_API_BASE_URL ??
			"http://localhost:4000/api");

const api = axios.create({
	baseURL,
	withCredentials: true, // CRITICAL: Allows browser to save & send httpOnly cookies
});

type ExtReq = AxiosRequestConfig & { _retry?: boolean; _retryCount?: number };

const isFinal401 = (
	responseData?: ErrorResponseData | Record<string, unknown>,
) => {
	if (!responseData) return false;
	const obj = responseData as Record<string, unknown>;
	const err = String(obj["error"] ?? obj["message"] ?? "").toLowerCase();
	return (
		err.includes("token expired") ||
		err.includes("expired") ||
		err.includes("invalid refresh") ||
		err.includes("you need to login first")
	);
};

api.interceptors.request.use(
	(config) => {
		// Fallback only if a non-httpOnly token is stored; otherwise browser sends httpOnly cookies automatically
		const token = Cookies.get("token");
		if (token) {
			config.headers = config.headers ?? {};
			config.headers.Authorization = `Bearer ${token}`;
		}
		return config;
	},
	(error) => Promise.reject(error),
);

api.interceptors.response.use(
	(response) => response,
	async (error: AxiosError<ErrorResponseData | Record<string, unknown>>) => {
		const originalRequest = (error.config as ExtReq) || ({} as ExtReq);
		const responseData = error?.response?.data as
			| ErrorResponseData
			| Record<string, unknown>
			| undefined;

		if (!error.response || error.response.status !== 401) {
			return Promise.reject(error);
		}

		const requestUrl = originalRequest.url ?? "";

		// Never trigger global logout redirect on failed login/signup attempts
		if (
			requestUrl.includes("/users/login") ||
			requestUrl.includes("/users/signup")
		) {
			return Promise.reject(error);
		}

		// If backend explicitly says session/refresh is invalid or user must log in, log out immediately
		if (isFinal401(responseData)) {
			Cookies.remove("token");
			httpLogout("expired");
			return Promise.reject(new Error("Session expired. Please login again."));
		}

		// Allow one automatic retry for transient 401s
		originalRequest._retryCount = (originalRequest._retryCount || 0) + 1;
		if (originalRequest._retryCount <= 1 && !originalRequest._retry) {
			originalRequest._retry = true;
			try {
				return api(originalRequest);
			} catch {
				// fall through to logout
			}
		}

		Cookies.remove("token");
		httpLogout("expired");
		return Promise.reject(new Error("Unauthorized. Redirecting to login."));
	},
);

let queryClient: QueryClient | null = null;
let logoutHandler: ((reason: LogoutReason) => void) | null = null;

export const registerQueryClient = (qc: QueryClient) => {
	queryClient = qc;
};

export function registerLogoutHandler(handler: (reason: LogoutReason) => void) {
	logoutHandler = handler;
	return () => {
		if (logoutHandler === handler) logoutHandler = null;
	};
}

export function triggerLogout(reason: LogoutReason = "unknown") {
	logoutHandler?.(reason);
}

export const httpLogout = (reason: LogoutReason) => {
	if (queryClient) {
		try {
			queryClient.cancelQueries();
			queryClient.removeQueries();
			queryClient.resetQueries();
		} catch {
			// ignore
		}
	}

	if (logoutHandler) {
		logoutHandler(reason);
		return;
	}

	if (typeof window !== "undefined") {
		try {
			Cookies.remove("token");
		} catch {
			// ignore
		}
		window.location.href = "/login";
	}
};

export default api;
