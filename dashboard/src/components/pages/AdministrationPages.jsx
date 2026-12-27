import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { useAuth } from "../../context/useAuth";
import { apiFetch } from "../../services/api";
import { changeOwnPassword } from "../../services/auth";
import { confirmToast } from "../ConfirmationToast";
import FormField from "../FormField";
import { RecordFormScreen, RecordListHeader } from "./RecordScreens";
import useRecordEditor from "./useRecordEditor";

const roleLabels = {
  Administrator: "Administrador",
  Logistics: "Logistica",
  Mechanics: "Mecanica",
};

const planLabels = new Map([
  ["basic", "Básico"],
  ["professional", "Profesional"],
  ["enterprise", "Empresarial"],
  ["demo", "Demo"],
]);

function OrganizationSummary({ organization }) {
  const fields = [
    ["RUT / identificación fiscal", organization.taxId],
    ["Dirección", organization.address],
    ["Teléfono", organization.phone],
    ["Contacto de facturación", organization.billingContact],
    ["Estado", organization.status === "active" ? "Activa" : "Suspendida"],
    ["Plan de pago", planLabels.get(organization.planCode) ?? (organization.planCode || "Sin plan asignado")],
  ];

  return (
    <section className="card shadow-sm" aria-labelledby="organization-summary-title">
      <h2 id="organization-summary-title" className="card-header h6 mb-0">Datos de la organización</h2>
      <div className="card-body">
        <p className="h5 text-break mb-3">{organization.name}</p>
        <dl className="row g-3 mb-0">
          {fields.filter(([, value]) => value).map(([label, value]) => (
            <div className="col-sm-6 col-xl-4" key={label}>
              <dt className="small text-muted">{label}</dt>
              <dd className="text-break mb-0">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

const emptyUserForm = {
  fullName: "",
  email: "",
  password: "",
  status: "active",
  roleIds: [],
};
const userToForm = (item) => ({
  fullName: item.fullName,
  email: item.email,
  password: "",
  status: item.status,
  roleIds: item.roles.map((role) => role.id),
});

const fail = (value) => toast.error(value.message || "No se pudo completar la solicitud.");
const userStatus = (value) => value === "active" ? "Activo" : "Inactivo";

export function UserAdministrationPage() {
  const { user, hasPermission, canWrite } = useAuth();
  const [organization, setOrganization] = useState(null);
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [audit, setAudit] = useState([]);
  const canManage = canWrite("users.manage");
  const editor = useRecordEditor("/admin", "/api/admin/users", {
    canCreate: canManage, canUpdate: canManage, emptyForm: emptyUserForm, toForm: userToForm,
  });
  const { editing, form, setForm } = editor;

  const load = useCallback(async () => {
    const results = await Promise.allSettled([
        hasPermission("organization.read") ? apiFetch("/api/admin/organization") : null,
        apiFetch("/api/admin/users"),
        apiFetch("/api/admin/users/roles"),
        hasPermission("audit.read") ? apiFetch("/api/admin/organization/audit") : [],
    ]);
    const [organizationResult, usersResult, rolesResult, auditResult] = results;
    if (organizationResult.status === "fulfilled") setOrganization(organizationResult.value);
    if (usersResult.status === "fulfilled") setUsers(usersResult.value);
    if (rolesResult.status === "fulfilled") setRoles(rolesResult.value);
    if (auditResult.status === "fulfilled") setAudit(auditResult.value);
    for (const result of results) if (result.status === "rejected") fail(result.reason);
  }, [hasPermission]);

  useEffect(() => { load(); }, [load]);

  const toggleRole = (roleId) => setForm((current) => ({
    ...current,
    roleIds: current.roleIds.includes(roleId)
      ? current.roleIds.filter((id) => id !== roleId)
      : [...current.roleIds, roleId],
  }));

  const submit = async (event) => {
    event.preventDefault();
    try {
      if (editing) {
        toast.info("Actualizando usuario...");
        await apiFetch(`/api/admin/users/${editing.id}`, {
          method: "PUT",
          body: {
            fullName: form.fullName,
            email: form.email,
            status: form.status,
            ...(form.password ? { password: form.password } : {}),
          },
        });
        if (editing.id !== user.id) {
          await apiFetch(`/api/admin/users/${editing.id}/roles`, {
            method: "PUT",
            body: { roleIds: form.roleIds },
          });
        }
        toast.success("Usuario actualizado.");
      } else {
        await apiFetch("/api/admin/users", { method: "POST", body: form });
        toast.success("Usuario creado.");
      }
      editor.close();
      load();
    } catch (value) {
      fail(value);
    }
  };

  const deactivate = (item) => confirmToast(`¿Desactivar a ${item.fullName}?`, async () => {
    try {
      await apiFetch(`/api/admin/users/${item.id}`, { method: "DELETE" });
      toast.success("Usuario desactivado.");
      load();
    } catch (value) {
      fail(value);
    }
  });

  if (editor.isForm) return (
    <RecordFormScreen editor={editor} createTitle="Nuevo usuario" editTitle="Editar usuario">
        <form className="card card-body shadow-sm" onSubmit={submit}>
          <FormField label="Nombre completo"><input className="form-control" value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} required /></FormField>
          <FormField label="Correo electrónico"><input className="form-control" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></FormField>
          {editing?.id !== user.id && <FormField label={editing ? "Nueva contraseña (opcional)" : "Contraseña (mínimo 8 caracteres)"}><input className="form-control" type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required={!editing} minLength="8" autoComplete="new-password" /></FormField>}
          <FormField label="Estado"><select className="form-select" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
            <option value="active">Activo</option>
            <option value="inactive">Inactivo</option>
          </select></FormField>
          {editing?.id === user.id ? <p className="small text-muted mb-2">Tus perfiles se conservan. La contrasena tambien se cambia desde Mi perfil.</p> : <fieldset className="mb-3">
            <legend className="fs-6">Perfiles</legend>
            {roles.map((role) => <label className="form-check" key={role.id}>
              <input className="form-check-input" type="checkbox" checked={form.roleIds.includes(role.id)} onChange={() => toggleRole(role.id)} />
              <span className="form-check-label">{roleLabels[role.name] || role.name}</span>
            </label>)}
          </fieldset>}
          <div className="d-flex flex-wrap gap-2">
            <button className="btn btn-primary">{editing ? "Guardar cambios" : "Crear usuario"}</button>
            <button type="button" className="btn btn-outline-secondary" onClick={editor.close}>Cancelar</button>
          </div>
        </form>
    </RecordFormScreen>
  );
  return <>
    <RecordListHeader title="Administración de organización" onRefresh={load} />
    <div className="row g-4">
      {organization && <div className="col-12"><OrganizationSummary organization={organization} /></div>}
      <div className="col-12">
        <section className="card shadow-sm" aria-labelledby="organization-users-title">
          <div className="card-header d-flex align-items-center justify-content-between flex-wrap gap-2">
            <h2 id="organization-users-title" className="h6 mb-0">Usuarios</h2>
            <button type="button" aria-disabled={!canManage} className={canManage ? "btn btn-primary" : "btn btn-outline-secondary opacity-75"} onClick={() => editor.open()}>Nuevo usuario</button>
          </div>
          <div className="table-responsive">
            <table className="table mb-0">
            <thead><tr><th>Nombre</th><th>Email</th><th>Estado</th><th>Perfiles</th><th /></tr></thead>
            <tbody>{users.map((item) => <tr key={item.id}>
              <td>{item.fullName}</td><td>{item.email}</td><td>{userStatus(item.status)}</td>
              <td>{item.roles.map((role) => roleLabels[role.name] || role.name).join(", ") || "-"}</td>
              <td className="text-nowrap">{canManage && <button className="btn btn-sm btn-outline-primary me-1" onClick={() => editor.open(item.id)}>Editar</button>}{canManage && item.id !== user.id && item.status === "active" && <button className="btn btn-sm btn-outline-danger" onClick={() => deactivate(item)}>Desactivar</button>}</td>
            </tr>)}</tbody>
            </table>
          </div>
        </section>
      </div>
      {hasPermission("audit.read") && <div className="col-12"><div className="card shadow-sm"><div className="card-header">Auditoria reciente</div><ul className="list-group list-group-flush">{audit.slice(0, 20).map((entry) => <li className="list-group-item" key={entry.id}><strong>{entry.action}</strong> · {entry.actor?.fullName || "Sistema"}</li>)}</ul></div></div>}
    </div>
  </>;
}

export function ProfilePage() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirmation: "" });

  const submit = async (event) => {
    event.preventDefault();
    if (form.newPassword !== form.confirmation) return toast.error("Las contrasenas no coinciden.");
    try {
      toast.info("Actualizando contrasena...");
      await changeOwnPassword(form.currentPassword, form.newPassword);
      toast.success("Contrasena actualizada. Inicia sesion nuevamente.");
      logout();
      navigate("/login", { replace: true });
    } catch (value) {
      fail(value);
    }
  };

  return <><h1 className="h3 mb-4">Mi perfil</h1><form className="card card-body shadow-sm col-lg-5" onSubmit={submit}>
    <h2 className="h5">Cambiar contrasena</h2>
    <FormField label="Contraseña actual"><input className="form-control" type="password" value={form.currentPassword} onChange={(event) => setForm({ ...form, currentPassword: event.target.value })} autoComplete="current-password" required /></FormField>
    <FormField label="Nueva contraseña (mínimo 8 caracteres)"><input className="form-control" type="password" value={form.newPassword} onChange={(event) => setForm({ ...form, newPassword: event.target.value })} autoComplete="new-password" minLength="8" required /></FormField>
    <FormField label="Repetir nueva contraseña"><input className="form-control" type="password" value={form.confirmation} onChange={(event) => setForm({ ...form, confirmation: event.target.value })} autoComplete="new-password" minLength="8" required /></FormField>
    <button className="btn btn-primary align-self-start">Actualizar contrasena</button>
  </form></>;
}
