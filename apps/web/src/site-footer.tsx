import { Footer, type FooterColumn } from "@luxydrive/ui";

export const siteFooterColumns: FooterColumn[] = [
  {
    title: "Experiencias",
    links: [
      { label: "Ver experiencias", href: "/experiencias/" },
      { label: "Ofertas", href: "/ofertas" },
    ],
  },
  {
    title: "Tu cuenta",
    links: [
      { label: "Mi cuenta", href: "/cuenta" },
      { label: "Crear cuenta", href: "/registro" },
      { label: "Iniciar sesión", href: "/acceso" },
    ],
  },
  {
    title: "Proveedores",
    links: [
      { label: "Publica tu vehículo", href: "/proveedor/registro" },
      { label: "Panel de proveedor", href: "/proveedor/" },
    ],
  },
];

/** Pie común de las pantallas públicas y de la cuenta del cliente. */
export function SiteFooter() {
  return <Footer columns={siteFooterColumns} />;
}
