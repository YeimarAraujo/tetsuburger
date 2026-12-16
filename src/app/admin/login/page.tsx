import { Logo } from "@/components/ui/logo";
import { LoginForm } from "@/components/admin/login-form";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Iniciar sesión · TETSU BURGER Admin",
  robots: { index: false, follow: false },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ acceso?: string }>;
}) {
  const { acceso } = await searchParams;
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-sm space-y-4">
        <div className="text-center">
          <Logo className="mx-auto h-14 w-auto" />
          <h1 className="mt-3 font-display text-2xl tracking-wide uppercase sm:text-3xl">
            Panel administrativo
          </h1>
        </div>

        <div className="rounded-xl border bg-background p-6 shadow-sm">
          {acceso === "perfil" && (
            <p role="alert" className="mb-4 text-sm">
              Esta cuenta no tiene acceso al panel. Si eres domiciliario, ingresa
              desde la app Tetsu Delivery. Para acceder al panel, usa una cuenta de operador.
            </p>
          )}
          {acceso === "verificacion" && (
            <p role="alert" className="mb-4 text-sm">
              No pudimos verificar tus permisos. Vuelve a iniciar sesión.
            </p>
          )}
          <LoginForm />
        </div>
      </div>
    </div>
  );
}