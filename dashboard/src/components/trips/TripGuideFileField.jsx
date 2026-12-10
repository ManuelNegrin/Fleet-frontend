import { useId, useRef } from "react";

export default function TripGuideFileField({ attempt, onSelect, disabled = false, error, label = "Guía de carga (opcional)" }) {
  const id = useId();
  const input = useRef(null);
  return <div className="mb-3">
    <label className="form-label small fw-semibold" htmlFor={id}>{label}</label>
    <input ref={input} id={id} className="visually-hidden" tabIndex={-1} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
      disabled={disabled} aria-describedby={`${id}-help`} aria-invalid={Boolean(error)}
      onChange={(event) => { const file = event.target.files?.[0]; if (file) onSelect(file); event.target.value = ""; }} />
    <div className="d-flex flex-wrap align-items-center gap-2"><button type="button" className="btn btn-outline-secondary" disabled={disabled} onClick={() => input.current?.click()}>Seleccionar archivo</button><span className="small text-muted">{attempt ? "Archivo seleccionado" : "Sin archivo seleccionado"}</span></div>
    <div id={`${id}-help`} className="form-text">PDF, JPG o PNG · Hasta 10 MiB por archivo. Respaldo operativo, sin emisión ni validación de documentación oficial.</div>
    {attempt && <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 border rounded p-2 mt-2">
      <span className="text-break small">{attempt.file.name} <span className="text-muted">({(attempt.file.size / 1024).toLocaleString("es-UY", { maximumFractionDigits: 1 })} KB)</span></span>
      <button className="btn btn-sm btn-outline-secondary" type="button" disabled={disabled} onClick={() => { if (input.current) input.current.value = ""; onSelect(null); }}>Quitar selección</button>
    </div>}
    {error && <div className="text-danger small mt-2" role="alert">{error}{!attempt && <button type="button" className="btn btn-sm btn-outline-secondary d-block mt-2" disabled={disabled} onClick={() => onSelect(null)}>Descartar selección</button>}</div>}
  </div>;
}
