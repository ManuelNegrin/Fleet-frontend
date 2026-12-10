import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { useAuth } from "../../context/useAuth";
import { getGuideDownload, isGuideAbort, listTripGuides, openGuideDownload } from "../../services/tripGuides";
import TripGuideModal from "./TripGuideModal";

export default function TripGuidesPanel({ trip, refreshKey = 0 }) {
  const { hasPermission } = useAuth();
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [show, setShow] = useState(false);
  const [downloading, setDownloading] = useState(null);
  const downloadController = useRef(null);
  const loadController = useRef(null);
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
      {hasPermission("trips.update") && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => setShow(true)}>Adjuntar guía</button>}
    </div>
    <div className="card-body">
      <p className="small text-muted">Respaldos de la operación aportados por la empresa. No se emite ni valida documentación oficial.</p>
      {loading ? <p role="status" className="text-muted mb-0">Cargando guías…</p>
        : error ? <div className="alert alert-danger mb-0" role="alert">{error}<button type="button" className="btn btn-sm btn-outline-danger ms-2" onClick={refresh}>Reintentar</button></div>
          : !result?.attachments?.length ? <p className="text-muted mb-0">Este viaje todavía no tiene guías adjuntas.</p>
            : <ul className="list-group list-group-flush">{result.attachments.map((attachment) => <li key={attachment.id} className="list-group-item px-0 d-flex flex-wrap align-items-center justify-content-between gap-2">
              <div className="text-break"><div>{attachment.originalName}</div><small className="text-muted">{new Date(attachment.createdAt).toLocaleDateString("es-UY")} · {(attachment.sizeBytes / 1024).toLocaleString("es-UY", { maximumFractionDigits: 1 })} KB</small></div>
              <button type="button" className="btn btn-sm btn-outline-primary" disabled={Boolean(downloading)} onClick={() => download(attachment)}>{downloading === attachment.id ? "Preparando…" : "Descargar"}</button>
            </li>)}</ul>}
    </div>
    {show && <TripGuideModal trip={trip} onClose={() => { setShow(false); refresh(); }} />}
  </section>;
}
