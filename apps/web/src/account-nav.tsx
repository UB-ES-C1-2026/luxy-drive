import {
  AccountMenu,
  AccountMenuButton,
  AccountMenuDivider,
  AccountMenuLink,
  Avatar,
  NotificationLink,
  TopNavLink,
} from "@luxydrive/ui";
import { createLink, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { clearFavorites } from "./favorites";
import { refreshUnreadCount, setUnreadCount, useUnreadCount } from "./notifications";
import { logout, useSessionUser } from "./session";

const MenuLink = createLink(AccountMenuLink);
const NavLink = createLink(TopNavLink);
const BellLink = createLink(NotificationLink);

/** Menú de cuenta de la barra superior: el usuario con sesión o el acceso para visitantes. */
export function AccountNav() {
  const user = useSessionUser();
  const navigate = useNavigate();
  const unread = useUnreadCount();
  const userId = user?.role === "client" ? user.id : null;

  // Solo los clientes reciben avisos de reservas (US-024).
  useEffect(() => {
    if (userId === null) setUnreadCount(0);
    else void refreshUnreadCount();
  }, [userId]);

  // Proveedores, a su zona; visitantes, a darse de alta como proveedor. Una cuenta de
  // cliente o administrador no publica vehículos.
  const providerArea = user?.role === "provider" ? "/proveedor" : "/proveedor/registro";
  const publishTo = user?.role === "provider" ? "/proveedor/anuncios/nuevo" : "/proveedor/registro";
  const publish = user?.role !== "client" && user?.role !== "admin" && (
    // En móvil no cabe en la barra: está dentro del menú.
    <span className="hidden md:block">
      <NavLink to={publishTo}>Publica tu vehículo</NavLink>
    </span>
  );

  if (!user) {
    return (
      <div className="mb-3 flex items-center gap-2 md:mb-0">
        {publish}
        <AccountMenu>
          <MenuLink to="/acceso" strong>
            Iniciar sesión
          </MenuLink>
          <MenuLink to="/registro">Crear cuenta</MenuLink>
          <AccountMenuDivider />
          <MenuLink to="/proveedor/registro">Publica tu vehículo</MenuLink>
        </AccountMenu>
      </div>
    );
  }

  const signOut = async () => {
    try {
      await logout();
      clearFavorites();
      await navigate({ to: "/experiencias" });
    } catch {
      // Sin conexión la sesión sigue abierta; "Mi cuenta" permite reintentarlo con aviso.
      await navigate({ to: "/cuenta" });
    }
  };

  return (
    <div className="mb-3 flex items-center gap-2 md:mb-0">
      {publish}
      {user.role === "client" && <BellLink to="/cuenta" hash="avisos" count={unread} />}
      <AccountMenu name={user.name} avatar={<Avatar name={user.name} size="sm" />}>
        <MenuLink to="/cuenta" strong>
          Mi cuenta
        </MenuLink>
        {user.role === "provider" && <MenuLink to={providerArea}>Zona de proveedor</MenuLink>}
        {user.role === "admin" && <MenuLink to="/admin">Panel de administración</MenuLink>}
        <AccountMenuDivider />
        <AccountMenuButton onClick={signOut}>Cerrar sesión</AccountMenuButton>
      </AccountMenu>
    </div>
  );
}
