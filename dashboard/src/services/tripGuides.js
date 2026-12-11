import { apiFetch } from "./api.js";

export const GUIDE_MAX_BYTES = 10 * 1024 * 1024;
export const createGuideKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const endpoint = (tripId) => `/api/viajes/${encodeURIComponent(tripId)}/adjuntos`;

export function createGuideAttempt(file) {
  const type = file?.type === "image/jpg" ? "image/jpeg" : file?.type;
  const extensions = { "application/pdf": /\.pdf$/i, "image/jpeg": /\.jpe?g$/i, "image/png": /\.png$/i };
  const invalidName = file && Array.from(file.name).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 || character === "/" || character === "\\");
  if (!file || !extensions[type]?.test(file.name) || file.name.length > 255 || invalidName) {
    throw new Error("Seleccioná un archivo PDF, JPG o PNG con nombre y extensión válidos.");
  }
  if (file.size <= 0 || file.size > GUIDE_MAX_BYTES) throw new Error("La guía debe tener un tamaño mayor a cero y de hasta 10 MiB.");
  return { file, contentType: type, key: createGuideKey(), attachmentId: null, confirmed: null };
}

export const listTripGuides = (tripId, signal) => apiFetch(endpoint(tripId), { signal });
export const getGuideDownload = (tripId, attachmentId, signal) => apiFetch(`${endpoint(tripId)}/${encodeURIComponent(attachmentId)}/descarga`, { signal });
export const deleteTripGuide = (tripId, attachmentId, signal) => apiFetch(`${endpoint(tripId)}/${encodeURIComponent(attachmentId)}`, { method: "DELETE", signal });
const confirm = (tripId, id, signal) => apiFetch(`${endpoint(tripId)}/${encodeURIComponent(id)}/confirmar`, { method: "POST", signal });
const missingUpload = (error) => error.status === 409 && error.payload?.code === "UPLOAD_NOT_FOUND";
export const isGuideAbort = (error) => error?.name === "AbortError";

// Attempts and files live only in memory. Never persist signed credentials.
export async function uploadTripGuide(tripId, attempt, { signal, onStage = () => {} } = {}) {
  if (signal?.aborted) throw new DOMException("Operación cancelada", "AbortError");
  if (attempt.confirmed) return attempt.confirmed;
  onStage("preparing");
  const prepared = await apiFetch(`${endpoint(tripId)}/iniciar`, {
    method: "POST", headers: { "Idempotency-Key": attempt.key }, signal,
    body: { originalName: attempt.file.name, contentType: attempt.contentType, sizeBytes: attempt.file.size },
  });
  attempt.attachmentId = prepared.attachment.id;
  if (prepared.attachment.uploadStatus === "ready") {
    attempt.confirmed = prepared.attachment;
    return attempt.confirmed;
  }
  // A previous PUT may have succeeded even if its response was lost.
  if (!prepared.created) {
    onStage("confirming");
    try {
      const result = await confirm(tripId, attempt.attachmentId, signal);
      attempt.confirmed = result.attachment;
      return attempt.confirmed;
    } catch (error) { if (!missingUpload(error)) throw error; }
  }
  const upload = prepared.upload;
  let url;
  try { url = new URL(upload?.signedUrl); } catch { throw new Error("No se recibió una autorización de subida válida."); }
  if (url.protocol !== "https:" || url.username || url.password || !url.searchParams.get("token")) {
    throw new Error("No se recibió una autorización de subida válida.");
  }
  if (attempt.file.size > upload.maxBytes) throw new Error("La guía supera el límite configurado en el almacenamiento.");
  onStage("uploading");
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timeout = setTimeout(abort, 180000);
  let uploadError;
  try {
    // Intentionally bypass apiFetch: never send our JWT, cookies or API secret
    // to Storage. The signed token in this URL is the only upload credential.
    const response = await fetch(url.toString(), { method: "PUT", body: attempt.file,
      headers: { "Content-Type": attempt.contentType }, credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal });
    if (!response.ok) uploadError = new Error("No se pudo subir la guía. Podés reintentar sin crear otro viaje.");
  } catch {
    if (signal?.aborted) throw new DOMException("Operación cancelada", "AbortError");
    uploadError = new Error("La subida no terminó o se perdió la conexión. Reintentá la carga de la guía.");
  } finally { clearTimeout(timeout); signal?.removeEventListener("abort", abort); }
  onStage("confirming");
  try {
    const result = await confirm(tripId, attempt.attachmentId, signal);
    attempt.confirmed = result.attachment;
    return attempt.confirmed;
  } catch (error) {
    if (uploadError && missingUpload(error)) throw uploadError;
    throw error;
  }
}

export function openGuideDownload(result) {
  let url;
  try { url = new URL(result.signedUrl); } catch { throw new Error("No se recibió un enlace de descarga válido."); }
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("No se recibió un enlace de descarga válido.");
  const link = document.createElement("a");
  link.href = url.toString(); link.download = result.originalName; link.referrerPolicy = "no-referrer";
  document.body.appendChild(link); link.click(); link.remove();
}
