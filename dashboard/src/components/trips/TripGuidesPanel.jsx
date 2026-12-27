import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { useAuth } from "../../context/useAuth";
import { deleteTripGuide, getGuideDownload, isGuideAbort, listTripGuides, openGuideDownload } from "../../services/tripGuides";
import { confirmToast } from "../ConfirmationToast";
import TripGuideModal from "./TripGuideModal";

export default function TripGuidesPanel({ trip, refreshKey = 0, allowDelete = false, disabled = false }) {
  const { canWrite } = useAuth();
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [show, setShow] = useState(false);
  const [downloading, setDownloading] = useState(null);
  const [removing, setRemoving] = useState(null);
  const downloadController = useRef(null);
  const deleteController = useRef(null);
  const loadController = useRef(null);
  const deleteToastId = `trip-guide-delete-${trip.id}`;
  const refresh = useCallback(async () => {
    loadController.current?.abort();
    const operation = new AbortController(); loadController.current = operation;
    setLoading(true); setError("");
    try { const data = await listTripGuides(trip.id, operation.signal); if (!operation.signal.aborted) setResult(data); }
    catch (value) { if (!isGuideAbort(value) && !operation.signal.aborted) setError(value.message); }
    finally { if (!operation.signal.aborted) setLoading(false); }
  }, [trip.id]);
  useEffect(() => { refresh(); return () => loadController.current?.abort(); }, [refresh, refreshKey]);
  useEffect(() => () => downloadController.current?.abort(), []);
  useEffect(() => () => {
    toast.dismiss(deleteToastId);
    deleteController.current?.abort();
  }, [deleteToastId]);
  const remove = async (attachment) => {
    if (deleteController.current) return;
    const operation = new AbortController(); deleteController.current = operation; setRemoving(attachment.id);
    try {
      await deleteTripGuide(trip.id, attachment.id, operation.signal);
      if (operation.signal.aborted) return;
      setResult((current) => {
        if (!current) return current;
        const attachments = current.attachments.filter((item) => item.id !== attachment.id);
        return { ...current, attachments, guideCount: attachments.length, hasGuide: attachments.length > 0 };
      });
      toast.success("Guía eliminada correctamente.");
    } catch (value) { if (!isGuideAbort(value) && !operation.signal.aborted) toast.error(value.message); }
    finally { deleteController.current = null; if (!operation.signal.aborted) setRemoving(null); }
  };
  const confirmRemove = (attachment) => {
    if (disabled || deleteController.current || !canWrite("trips.update")) return;
    confirmToast(`¿Eliminar la guía «${attachment.originalName}» de este viaje? El archivo se eliminará y no se podrá recuperar.`,
      () => remove(attachment), { toastId: deleteToastId });
  };
  const download = async (attachment) => {
    if (downloadController.current) return;
    const operation = new AbortController(); downloadController.current = operation; setDownloading(attachment.id);
    try { const data = await getGuideDownload(trip.id, attachment.id, operation.signal); if (!operation.signal.aborted) openGuideDownload(data); }
    catch (value) { if (!isGuideAbort(value) && !operation.signal.aborted) toast.error(value.message); }
    finally { downloadController.current = null; if (!operation.signal.aborted) setDownloading(null); }
  };
  return <section className="card shadow-sm mt-4" aria-label="Guías de carga del viaje">
    <div className="card-header d-flex align-items-center justify-content-between flex-wrap gap-2">
      <strong>Guías de carga</strong>
      {canWrite("trips.update") && <button type="button" className="btn btn-sm btn-outline-primary" disabled={disabled || Boolean(removing)} onClick={() => setShow(true)}>Adjuntar guía</button>}
    </div>
    <div className="card-body">
      <p className="small text-muted">Respaldos de la operación aportados por la empresa. No se emite ni valida documentación oficial.</p>
      {loading ? <p role="status" className="text-muted mb-0">Cargando guías…</p>
        : error ? <div className="alert alert-danger mb-0" role="alert">{error}<button type="button" className="btn btn-sm btn-outline-danger ms-2" onClick={refresh}>Reintentar</button></div>
          : !result?.attachments?.length ? <p className="text-muted mb-0">Este viaje todavía no tiene guías adjuntas.</p>
            : <ul className="list-group list-group-flush">{result.attachments.map((attachment) => <li key={attachment.id} className="list-group-item px-0 d-flex flex-wrap align-items-center justify-content-between gap-2">
              <div className="text-break"><div>{attachment.originalName}</div><small className="text-muted">{new Date(attachment.createdAt).toLocaleDateString("es-UY")} · {(attachment.sizeBytes / 1024).toLocaleString("es-UY", { maximumFractionDigits: 1 })} KB</small></div>
              <div className="d-flex align-items-center gap-2">
                <button type="button" className="btn btn-sm btn-outline-primary" disabled={disabled || Boolean(downloading) || Boolean(removing)} onClick={() => download(attachment)}>{downloading === attachment.id ? "Preparando…" : "Descargar"}</button>
                {allowDelete && canWrite("trips.update") && <button type="button"
                  className="btn btn-sm btn-outline-danger d-inline-flex align-items-center justify-content-center"
                  disabled={disabled || Boolean(removing) || Boolean(downloading)} aria-busy={removing === attachment.id}
                  aria-label={`Eliminar guía ${attachment.originalName}`} title={`Eliminar guía ${attachment.originalName}`}
                  onClick={() => confirmRemove(attachment)}>
                  {removing === attachment.id ? <span className="spinner-border spinner-border-sm" aria-hidden="true" /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" />
                  </svg>}
                </button>}
              </div>
            </li>)}</ul>}
    </div>
    {show && canWrite("trips.update") && <TripGuideModal trip={trip} onClose={() => { setShow(false); refresh(); }} />}
  </section>;
}
