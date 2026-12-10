import { toast } from "react-toastify";

export const tripGuideToastId = (tripId) => `trip-guide-completion-${tripId}`;
export function confirmTripGuide(trip, onAttach, onSkip, onCancel) {
  let decided = false;
  const choose = (closeToast, action) => { if (decided) return; decided = true; closeToast(); action(); };
  toast.info(({ closeToast }) => <div>
    <p className="mb-2">Este viaje no tiene una guía adjunta. ¿Deseás adjuntarla antes de finalizar?</p>
    <div className="d-flex flex-wrap justify-content-end gap-2">
      <button type="button" className="btn btn-primary btn-sm" onClick={() => choose(closeToast, onAttach)}>Adjuntar guía</button>
      <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => choose(closeToast, onSkip)}>Finalizar sin guía</button>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => choose(closeToast, onCancel)}>Cancelar</button>
    </div>
  </div>, { toastId: tripGuideToastId(trip.id), position: "top-center", autoClose: false, closeOnClick: false, closeButton: false, draggable: false });
}
