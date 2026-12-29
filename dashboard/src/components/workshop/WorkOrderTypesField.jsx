export default function WorkOrderTypesField({ options, selected, onChange, catalog, legacyType }) {
  return (
    <fieldset className="mb-3">
      <legend className="form-label small fw-semibold mb-1">Tipos de trabajo</legend>
      {legacyType && <p className="small text-muted text-break mb-2">Tipo registrado anteriormente: {legacyType}</p>}
      {catalog.loading ? (
        <span className="small text-muted" role="status">Cargando tipos de trabajo…</span>
      ) : !options.length ? (
        <div className="d-flex flex-wrap align-items-center gap-2">
          <span className="small text-muted">No se pudieron cargar los tipos de trabajo.</span>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={catalog.refresh}>Reintentar</button>
        </div>
      ) : (
        <details>
          <summary className="form-select">
            {selected.length ? `${selected.length} ${selected.length === 1 ? "tipo seleccionado" : "tipos seleccionados"}` : "Seleccionar tipos de trabajo"}
          </summary>
          <div className="border rounded mt-1 px-3 py-1">
            {options.map((type) => (
              <label key={type} className="form-check py-2 mb-0">
                <input
                  type="checkbox"
                  className="form-check-input"
                  checked={selected.includes(type)}
                  onChange={(event) => onChange(event.target.checked ? [...selected, type] : selected.filter((item) => item !== type))}
                />
                {type}
              </label>
            ))}
          </div>
        </details>
      )}
      {selected.length > 0 && <p className="small text-break mt-2 mb-0">{selected.join(" · ")}</p>}
    </fieldset>
  );
}
