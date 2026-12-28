import { readSession } from "./session.js";

const API_URL = (import.meta.env?.VITE_API_URL || "").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(status, message, payload) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

export const apiFetch = async (endpoint, options = {}) => {
  const session = readSession();
  const headers = {
    Accept: "application/json",
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
    ...(options.organizationId ? { "X-Organization-Id": options.organizationId } : {}),
    ...(options.headers || {}),
  };
  const response = await fetch(`${API_URL}${endpoint}`, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });
  const contentType = response.headers.get("content-type") || "";
  if (response.ok && options.responseType === "blob") {
    if (!contentType.includes(options.headers.Accept)) throw new ApiError(response.status, "El servidor no devolvió un archivo Excel.");
    return response.blob();
  }
  const payload = contentType.includes("application/json") ? await response.json() : null;
  if (payload?.code === "DEMO_EXPIRED" && session?.token) {
    window.dispatchEvent(new CustomEvent("demo-expired", {
      detail: { message: payload.error, token: session.token },
    }));
  }
  if (payload?.code === "ORGANIZATION_READ_ONLY" && session?.token) {
    window.dispatchEvent(new CustomEvent("organization-read-only", { detail: { token: session.token } }));
  }
  if (!response.ok) throw new ApiError(response.status, payload?.error || "No se pudo completar la solicitud.", payload);
  return payload;
};
