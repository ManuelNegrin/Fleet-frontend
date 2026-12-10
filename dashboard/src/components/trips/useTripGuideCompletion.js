import { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { isGuideAbort, listTripGuides } from "../../services/tripGuides";
import { confirmTripGuide, tripGuideToastId } from "./confirmTripGuide";

export default function useTripGuideCompletion(scopeKey) {
  const [dialog, setDialog] = useState(null);
  const [checking, setChecking] = useState(null);
  const [pending, setPending] = useState(null);
  const [revision, setRevision] = useState(0);
  const controller = useRef(null);
  const scope = useRef(null);
  const pendingChoice = useRef(null);
  const toastIds = useRef(new Set());
  useEffect(() => {
    const currentScope = new AbortController(); scope.current = currentScope;
    const ids = toastIds.current;
    return () => { currentScope.abort(); controller.current?.abort(); pendingChoice.current = null; ids.forEach((id) => toast.dismiss(id)); ids.clear(); };
  }, [scopeKey]);
  const request = async (trip, onComplete) => {
    if (controller.current && !controller.current.signal.aborted) return;
    if (pendingChoice.current?.scopeKey === scopeKey) return;
    const toastId = tripGuideToastId(trip.id);
    const scopeSignal = scope.current?.signal;
    if (toast.isActive(toastId)) return;
    const operation = new AbortController(); controller.current = operation;
    setChecking({ scopeKey, tripId: trip.id });
    const execute = async () => {
      const completion = new AbortController(); controller.current = completion;
      setChecking({ scopeKey, tripId: trip.id });
      try { await onComplete(completion.signal); }
      catch (error) { if (!isGuideAbort(error) && !completion.signal.aborted) toast.error(error.message); }
      finally { if (controller.current === completion) { controller.current = null; setChecking(null); } }
    };
    try {
      const guides = await listTripGuides(trip.id, operation.signal);
      if (operation.signal.aborted || scopeSignal?.aborted) return;
      if (guides.hasGuide) { await onComplete(operation.signal); return; }
      toastIds.current.add(toastId);
      pendingChoice.current = { scopeKey, tripId: trip.id }; setPending(pendingChoice.current);
      const clearChoice = () => { pendingChoice.current = null; setPending(null); };
      confirmTripGuide(trip,
        () => { clearChoice(); if (!operation.signal.aborted && !scopeSignal?.aborted) setDialog({ scopeKey, trip, onComplete }); },
        () => { clearChoice(); if (!operation.signal.aborted && !scopeSignal?.aborted) execute(); }, clearChoice);
    } catch (error) { if (!isGuideAbort(error) && !operation.signal.aborted) toast.error(error.message); }
    finally { if (controller.current === operation) { controller.current = null; setChecking(null); } }
  };
  return {
    request, dialog: dialog?.scopeKey === scopeKey ? dialog : null,
    checkingTripId: checking?.scopeKey === scopeKey ? checking.tripId : null,
    pendingTripId: pending?.scopeKey === scopeKey ? pending.tripId : null,
    close: () => setDialog(null), revision, saved: () => setRevision((value) => value + 1),
  };
}
