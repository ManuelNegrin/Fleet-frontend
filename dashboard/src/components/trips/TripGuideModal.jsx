import { useEffect, useId, useRef, useState } from "react";
import { Modal } from "react-bootstrap";
import { toast } from "react-toastify";
import { createGuideAttempt, isGuideAbort, uploadTripGuide } from "../../services/tripGuides";
import TripGuideFileField from "./TripGuideFileField";

const stages = { preparing: "Preparando la carga…", uploading: "Subiendo guía…", confirming: "Verificando el archivo…", completing: "Finalizando viaje…" };
export default function TripGuideModal({ trip, onClose, onSaved, onComplete }) {
  const id = useId();
  const [attempt, setAttempt] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [confirmed, setConfirmed] = useState(null);
  const lock = useRef(false);
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  const select = (file) => {
    setError("");
    try { setAttempt(file ? createGuideAttempt(file) : null); } catch (value) { setAttempt(null); setError(value.message); }
  };
  const save = async (event) => {
    event.preventDefault();
    if (lock.current || (!confirmed && !attempt)) return;
    lock.current = true; setBusy(true); setError("");
    const operation = new AbortController(); controller.current = operation;
    let saved = confirmed;
    try {
      if (!saved) {
        saved = await uploadTripGuide(trip.id, attempt, { signal: operation.signal, onStage: setStage });
        if (operation.signal.aborted) return;
        setConfirmed(saved);
        onSaved?.(saved);
      }
      if (onComplete) { setStage("completing"); await onComplete(operation.signal); }
      if (operation.signal.aborted) return;
      if (!onComplete) toast.success("Guía adjuntada al viaje.");
      onClose();
    } catch (value) {
      if (!isGuideAbort(value) && !operation.signal.aborted) {
        setError(saved ? `La guía quedó guardada, pero no se pudo finalizar el viaje. ${value.message}` : value.message);
      }
    } finally { lock.current = false; if (!operation.signal.aborted) { setBusy(false); setStage(""); } }
  };
  return <Modal show centered onHide={busy ? undefined : onClose} backdrop={busy ? "static" : true} keyboard={!busy} aria-labelledby={id}>
    <Modal.Header closeButton={!busy} closeLabel="Cerrar"><Modal.Title id={id} className="h5">{onComplete ? "Adjuntar guía y finalizar viaje" : "Adjuntar guía de carga"}</Modal.Title></Modal.Header>
    <form onSubmit={save}>
      <Modal.Body>
        <p className="small text-muted text-break">{trip.rotation ? `Virada ${trip.rotation} · ` : ""}{trip.origin} – {trip.destination}</p>
        {confirmed ? <div className="alert alert-success" role="status">La guía ya está adjunta. Al reintentar no se volverá a subir el archivo.</div>
          : <TripGuideFileField attempt={attempt} onSelect={select} disabled={busy} label="Archivo de la guía *" />}
        {error && <div className="alert alert-danger py-2" role="alert">{error}</div>}
        {busy && <div className="small text-muted" role="status"><span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />{stages[stage] || "Procesando…"}</div>}
      </Modal.Body>
      <Modal.Footer>
        <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={onClose}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={busy || (!confirmed && !attempt)}>{busy ? "Procesando…" : confirmed && onComplete ? "Reintentar finalización" : onComplete ? "Guardar guía y finalizar viaje" : "Guardar guía"}</button>
      </Modal.Footer>
    </form>
  </Modal>;
}
