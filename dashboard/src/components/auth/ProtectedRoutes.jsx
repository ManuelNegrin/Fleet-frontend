import { Link, Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../../context/useAuth";

export default function ProtectedRoute({ permission }) {
  const { user, loading, hasPermission } = useAuth();
  if (loading) return <div className="app-loading">Validando sesion...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.isPlatformAdmin) return <Navigate to="/platform" replace />;
  if (permission && !hasPermission(permission)) return <>
    <div className="alert alert-danger" role="alert">No autorizado. No tenés acceso a este módulo.</div>
    <Link className="btn btn-outline-secondary" to="/">Volver al inicio</Link>
  </>;
  return <Outlet />;
}
