import {
  Banknote,
  CalendarDays,
  CreditCard,
  FileCheck2,
  Flag,
  LayoutDashboard,
  Megaphone,
  Newspaper,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { AdminTier } from "@/services/adminAuth";

export interface AdminNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Extra terms the page is found by in the top bar search, beyond its label. */
  keywords: string[];
  /** The back-office tiers that see it (server/src/common/types/role.ts); the server's `@Roles` is the real gate. */
  tiers: readonly AdminTier[];
}

const EVERYONE: readonly AdminTier[] = ["admin", "admin_limited", "moderator"];
const ADMIN_TEAM: readonly AdminTier[] = ["admin", "admin_limited"];
const MAIN_ADMIN: readonly AdminTier[] = ["admin"];

/**
 * One list, three consumers — the desktop rail, the mobile drawer and the top
 * bar's search index. It used to be written out twice (AdminSidebar's
 * NAV_ITEMS and AdminTopBar's FUNCTIONALITIES, the latter carrying a comment
 * saying it mirrored the former); the drawer would have made a third copy.
 * Every entry maps to a line under TODO.md's "## Admin".
 */
export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    href: "/admin",
    label: "Tableau de bord",
    icon: LayoutDashboard,
    keywords: ["statistiques", "réservations", "vue d'ensemble", "dashboard"],
    tiers: ADMIN_TEAM,
  },
  {
    href: "/admin/dossiers",
    label: "Dossiers coiffeurs",
    icon: FileCheck2,
    keywords: ["kbis", "rne", "diplôme", "pièce d'identité", "validation", "inscription"],
    tiers: ADMIN_TEAM,
  },
  {
    href: "/admin/avis",
    label: "Avis",
    icon: Flag,
    keywords: ["avis signalés", "modération", "masquer un avis", "signalement", "commentaires", "avis masqués"],
    tiers: EVERYONE,
  },
  {
    href: "/admin/comptes",
    label: "Comptes",
    icon: Users,
    keywords: ["utilisateurs", "suspendre", "bannir", "profils", "particuliers"],
    tiers: ADMIN_TEAM,
  },
  {
    href: "/admin/publicites",
    label: "Publicités",
    icon: Megaphone,
    keywords: ["bandeau", "bannière", "pop-up", "zones publicitaires", "ads"],
    tiers: MAIN_ADMIN,
  },
  {
    href: "/admin/contenu",
    label: "Contenu",
    icon: Newspaper,
    keywords: ["onboarding", "slides", "textes", "application mobile"],
    tiers: MAIN_ADMIN,
  },
  {
    href: "/admin/abonnements",
    label: "Abonnements",
    icon: CreditCard,
    keywords: ["coiffeur pro", "facturation", "plan", "essai"],
    tiers: ADMIN_TEAM,
  },
  {
    href: "/admin/rendez-vous",
    label: "Rendez-vous",
    icon: CalendarDays,
    keywords: ["réservations", "litiges", "annuler un rendez-vous", "agenda", "clients", "salons"],
    tiers: ADMIN_TEAM,
  },
  {
    href: "/admin/paiements",
    label: "Paiements",
    icon: Banknote,
    keywords: ["remboursement", "commission", "versements", "stripe", "litiges", "prestations"],
    tiers: MAIN_ADMIN,
  },
  {
    href: "/admin/parametres",
    label: "Paramètres",
    icon: Settings,
    keywords: ["mot de passe", "email", "administrateurs", "créer un admin"],
    tiers: EVERYONE,
  },
];

/** The pages a tier sees, in the rail's order. */
export function navItemsFor(tier: AdminTier): AdminNavItem[] {
  return ADMIN_NAV_ITEMS.filter((item) => item.tiers.includes(tier));
}

/** The page a path belongs to: the longest href it starts with (`/admin/rendez-vous/123` → Rendez-vous). */
function pageOf(pathname: string): AdminNavItem | undefined {
  return ADMIN_NAV_ITEMS.filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
}

/** Whether a tier may open this admin path; one under no page of the list is left to the server. */
export function canOpen(tier: AdminTier, pathname: string): boolean {
  const page = pageOf(pathname);
  return !page || page.tiers.includes(tier);
}

/** Where a tier lands: its first page (a moderator, on « Avis »). */
export function homeFor(tier: AdminTier): string {
  return navItemsFor(tier)[0]?.href ?? "/admin/parametres";
}
