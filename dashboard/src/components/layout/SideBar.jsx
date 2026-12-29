import { useEffect, useId, useState } from "react";
import Offcanvas from "react-bootstrap/Offcanvas";
import { matchPath, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/useAuth";

const menu = [
  { to: "/", label: "Resumen", permission: "dashboard.read" },
  { to: "/viajes", label: "Viajes", permission: "trips.read" },
  { to: "/clientes", label: "Clientes", permission: "customers.read" },
  { to: "/vehiculos", label: "Vehículos", permission: "vehicles.read" },
  {
    label: "Personal",
    children: [
      { to: "/choferes", label: "Choferes", permission: "drivers.read" },
      { to: "/viaticos", label: "Viáticos", permission: "driver_entries.manage", demoOnly: true },
    ],
  },
  {
    label: "Combustible",
    children: [
      { to: "/combustible", label: "Tickets", permission: "fuel_tickets.read" },
      { to: "/consumos", label: "Consumos", permission: "fuel_tickets.read" },
    ],
  },
  {
    label: "Taller",
    children: [
      { to: "/taller", label: "Órdenes de taller", permission: "work_orders.read" },
      { label: "Stock de taller", permission: "work_orders.read" },
    ],
  },
  { to: "/admin", label: "Administración", permission: "users.manage" },
];

function MenuLink({ to, label, onSelect }) {
  return <NavLink to={to} end={to === "/"} onClick={onSelect} className="nav-link">{label}</NavLink>;
}

function MenuGroup({ item, active, expanded, onToggle, onSelect }) {
  const id = useId();
  return (
    <div>
      <button
        type="button"
        className={`nav-link nav-group-toggle w-100 d-flex justify-content-between align-items-center ${active ? "has-active-link" : ""}`}
        aria-expanded={expanded}
        aria-controls={id}
        onClick={onToggle}
      >
        {item.label}
        <span className="nav-group-chevron" aria-hidden="true" />
      </button>
      <div id={id} className="nav-submenu ms-3 ps-2 mt-1" hidden={!expanded}>
        {item.children.map(({ to, label }) => to ? (
          <MenuLink key={label} to={to} label={label} onSelect={onSelect} />
        ) : (
          <button key={label} type="button" className="nav-link nav-coming-soon w-100 text-start" disabled>
            {label}
            <small className="d-block">Próximamente</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function Navigation({ onSelect }) {
  const { user, logout, hasPermission } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [disclosure, setDisclosure] = useState(null);
  const items = menu
    .map((item) => item.children ? {
      ...item,
      children: item.children.flatMap((child) => {
        if (child.demoOnly && user?.driverEntriesEnabled !== true) return [{ label: child.label }];
        return hasPermission(child.permission) ? [child] : [];
      }),
    } : item)
    .filter((item) => item.children ? item.children.some(({ to }) => to) : hasPermission(item.permission));
  const activeGroup = items.find(({ children }) =>
    children?.some(({ to }) => to && matchPath({ path: to, end: false }, pathname)),
  )?.label;
  const expandedGroup = disclosure?.pathname === pathname ? disclosure.label : activeGroup;

  return (
    <>
      <nav aria-label="Navegación principal" className="nav nav-pills flex-column gap-1 mt-2 mb-3">
        {items.map((item) => item.children ? (
          <MenuGroup
            key={item.label}
            item={item}
            active={activeGroup === item.label}
            expanded={expandedGroup === item.label}
            onToggle={() => setDisclosure({ pathname, label: expandedGroup === item.label ? null : item.label })}
            onSelect={onSelect}
          />
        ) : <MenuLink key={item.to} {...item} onSelect={onSelect} />)}
      </nav>
      <div className="nav-account mt-auto pt-3 d-grid gap-2">
        <div className="small text-white-50 text-break">{user?.fullName}</div>
        <NavLink className="nav-link" to="/perfil" onClick={onSelect}>Mi perfil</NavLink>
        <button
          type="button"
          className="btn btn-outline-light"
          onClick={() => {
            onSelect?.();
            logout();
            navigate("/login", { replace: true });
          }}
        >
          Salir
        </button>
      </div>
    </>
  );
}

export default function SideBar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    const onBreakpointChange = (event) => { if (event.matches) setMenuOpen(false); };
    desktop.addEventListener("change", onBreakpointChange);
    return () => desktop.removeEventListener("change", onBreakpointChange);
  }, []);

  return (
    <>
      <aside className="sidebar d-none d-md-flex p-3">
        <div className="sidebar-brand">FIXORIS</div>
        <Navigation />
      </aside>
      <header className="mobile-header d-flex d-md-none align-items-center justify-content-between gap-3 px-3">
        <span className="sidebar-brand mb-0">FIXORIS</span>
        <button
          type="button"
          className="btn btn-outline-light mobile-menu-button"
          aria-controls="mobile-navigation"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <span aria-hidden="true">☰</span> Menú
        </button>
      </header>
      <Offcanvas
        id="mobile-navigation"
        className="mobile-navigation d-md-none"
        aria-labelledby="mobile-navigation-title"
        show={menuOpen}
        onHide={closeMenu}
      >
        <Offcanvas.Header closeButton closeLabel="Cerrar menú" closeVariant="white">
          <Offcanvas.Title id="mobile-navigation-title">Menú</Offcanvas.Title>
        </Offcanvas.Header>
        <Offcanvas.Body className="d-flex flex-column">
          <Navigation onSelect={closeMenu} />
        </Offcanvas.Body>
      </Offcanvas>
    </>
  );
}
