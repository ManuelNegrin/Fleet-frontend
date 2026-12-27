import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import SideBar from "./SideBar";
import { useAuth } from "../../context/useAuth";

export default function Layout() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  return <div className="app-layout"><SideBar /><main className="content-area p-3 p-md-4">
    {user?.readOnly && <div className="alert alert-warning" role="status">La organización está en modo solo lectura. Podés consultar los registros existentes.</div>}
    <Outlet />
  </main></div>;
}
