"use client";

import { canOpen, homeFor } from "@/components/admin/adminNav";
import { type AdminSession, getAdminSession } from "@/services/adminAuth";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";

const AdminSessionContext = createContext<AdminSession | null>(null);

/** The signed-in back-office account; only rendered inside AdminAuthGuard, so never null there. */
export function useAdminSession(): AdminSession {
  const session = useContext(AdminSessionContext);
  if (!session) throw new Error("useAdminSession is used outside AdminAuthGuard");
  return session;
}

/**
 * Client-side gate — this app has no server-side session middleware (auth is
 * client-driven via Supabase everywhere else in this project too). Blocks
 * the sidebar/page from rendering until a real admin session is confirmed;
 * anything else redirects to /login. A page the account's tier doesn't see
 * (adminNav.ts) sends it to its own first page — a moderator to « Avis ».
 * The server's `@Roles` stays the real gate.
 */
export function AdminAuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<AdminSession | null>(null);

  useEffect(() => {
    let cancelled = false;

    getAdminSession().then((found) => {
      if (cancelled) return;
      if (!found) {
        router.replace("/login");
        return;
      }
      setSession(found);
    });

    return () => {
      cancelled = true;
    };
  }, [router]);

  const allowed = session !== null && canOpen(session.tier, pathname);

  useEffect(() => {
    if (session && !allowed) router.replace(homeFor(session.tier));
  }, [session, allowed, router]);

  if (!session || !allowed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#17243a]">
        <p className="text-sm text-[#93a6bc]">Vérification…</p>
      </div>
    );
  }

  return <AdminSessionContext.Provider value={session}>{children}</AdminSessionContext.Provider>;
}
