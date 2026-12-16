import "@/components/admin/admin-surface.css";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import { LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { signOutAction } from "@/features/auth/actions";
import { SidebarNav } from "@/components/admin/sidebar-nav";
import { MobileNav } from "@/components/admin/mobile-nav";
import { AdminSectionNavAuto } from "@/components/admin/admin-section-nav-auto";
import { Logo } from "@/components/ui/logo";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Defensa en profundidad: el middleware ya protege, esto refuerza.
  if (!user) {
    redirect("/admin/login");
  }

  // Exige perfil de staff (fila en profiles). Un usuario de Auth sin perfil no
  // puede entrar al panel ni invocar sus server actions.
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) redirect("/admin/login?acceso=verificacion");
  if (!profile) {
    redirect("/admin/login?acceso=perfil");
  }

  const [reviewsRes, pqrRes, inventoryRes] = await Promise.all([
    supabase
      .from("product_reviews")
      .select("id", { count: "exact", head: true })
      .eq("status", "PENDIENTE"),
    supabase
      .from("pqr_requests")
      .select("id", { count: "exact", head: true })
      .eq("status", "NUEVO"),
    supabase
      .from("inventory_items")
      .select("current_stock, min_stock")
      .eq("is_active", true),
  ]);

  const badges = {
    reviews: reviewsRes.count ?? 0,
    pqr: pqrRes.count ?? 0,
    lowStock: (inventoryRes.data ?? []).filter(
      (item) => item.current_stock <= item.min_stock
    ).length,
  };

  return (
    <div
      className={`${geistMono.variable} admin-surface flex min-h-screen`}
    >
      {/* Sidebar escritorio */}
      <aside className="sticky top-0 hidden h-screen w-60 flex-col border-r bg-background md:flex">
        <div className="flex h-16 items-center gap-3 border-b px-6">
          <Logo className="h-10 w-auto" />
          <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
            Admin
          </span>
        </div>
        <div className="flex-1 overflow-y-auto py-4">
          <SidebarNav badges={badges} />
        </div>
        <div className="border-t p-3">
          <form action={signOutAction}>
            <Button
              variant="ghost"
              className="w-full justify-start text-muted-foreground"
              type="submit"
            >
              <LogOut className="size-4" />
              Cerrar sesión
            </Button>
          </form>
        </div>
      </aside>

      {/* Barra móvil */}
      <div className="fixed inset-x-0 top-0 z-40 flex h-14 items-center justify-between border-b bg-background px-4 md:hidden">
        <div className="flex items-center gap-2">
          <MobileNav badges={badges} />
          <Logo className="h-9 w-auto" />
        </div>
        <form action={signOutAction}>
          <Button variant="ghost" size="icon" type="submit" aria-label="Cerrar sesión">
            <LogOut className="size-4" />
          </Button>
        </form>
      </div>

      <main className="min-w-0 flex-1 pt-14 md:pt-0">
        <AdminSectionNavAuto exclude={["/admin/pedidos"]} />
        {children}
      </main>
    </div>
  );
}
