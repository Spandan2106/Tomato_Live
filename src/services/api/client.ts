import { getStoredToken } from "../../utils/storage";

const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "";

export const API_BASE_URL = rawBaseUrl.trim().replace(/\/+$/, "");

export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export function isApiConfigured(): boolean {
  return API_BASE_URL.length > 0;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly userMessage: string;

  constructor(status: number, message: string, code = "API_ERROR") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.userMessage = message;
  }
}

type UnauthorizedHandler = (rejectedToken: string) => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

export function mapStatusToFallbackMessage(status: number): string {
  switch (status) {
    case 400:
      return "The request was invalid. Please review your input and try again.";
    case 401:
      return "Your session has expired or authentication is required.";
    case 403:
      return "You do not have permission to perform this action.";
    case 404:
      return "The requested resource could not be found.";
    case 409:
      return "This action conflicts with the current state of the resource.";
    case 410:
      return "This offer or resource has expired.";
    case 429:
      return "Too many requests. Please wait a moment and try again.";
    case 503:
      return "A required backend service is temporarily unavailable.";
    default:
      return status >= 500
        ? "The server encountered an unexpected error. Please try again later."
        : "Unable to complete the request.";
  }
}

export interface RequestOptions extends Omit<RequestInit, "headers"> {
  headers?: Record<string, string>;
  skipAuth?: boolean;
  /** Do not trigger global 401 logout handler (e.g., on login form) */
  suppressUnauthorizedEvent?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const {
    headers = {},
    skipAuth = false,
    suppressUnauthorizedEvent = false,
    body,
    ...rest
  } = options;

  const requestHeaders: Record<string, string> = {
    Accept: "application/json",
    ...headers
  };
  let requestToken: string | null = null;

  if (body !== undefined && !requestHeaders["Content-Type"]) {
    requestHeaders["Content-Type"] = "application/json";
  }

  if (!skipAuth) {
    requestToken = getStoredToken();
    if (requestToken) {
      requestHeaders.Authorization = `Bearer ${requestToken}`;
    }
  }

  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      ...rest,
      headers: requestHeaders,
      body
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError(0, "Request cancelled.", "ABORTED");
    }
    throw new ApiError(
      0,
      "Cannot reach the Tomato Live API. Verify VITE_API_BASE_URL, network connectivity, and backend CORS settings.",
      "NETWORK_ERROR"
    );
  }

  const contentType = response.headers.get("content-type") ?? "";
  let parsed: unknown = null;

  if (contentType.includes("application/json")) {
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
  } else {
    // Handle unexpected HTML response (e.g., SPA fallback when API base URL is unset)
    const text = await response.text().catch(() => "");
    if (text.trimStart().startsWith("<!doctype") || text.trimStart().startsWith("<html")) {
      throw new ApiError(
        response.status || 0,
        "API endpoint returned HTML instead of JSON. Configure VITE_API_BASE_URL to point to your Tomato Live backend server.",
        "INVALID_API_RESPONSE"
      );
    }
  }

  if (!response.ok) {
    const backendMessage =
      isRecord(parsed) && typeof parsed.message === "string" && parsed.message.trim().length > 0
        ? parsed.message.trim()
        : mapStatusToFallbackMessage(response.status);

    if (
      response.status === 401 &&
      !skipAuth &&
      !suppressUnauthorizedEvent &&
      requestToken
    ) {
      unauthorizedHandler?.(requestToken);
    }

    throw new ApiError(
      response.status,
      backendMessage,
      response.status === 401
        ? "UNAUTHORIZED"
        : response.status === 403
          ? "FORBIDDEN"
          : response.status === 409
            ? "CONFLICT"
            : response.status === 410
              ? "EXPIRED"
              : response.status === 429
                ? "RATE_LIMITED"
                : "HTTP_ERROR"
    );
  }

  return parsed as T;
}
