import { createPublicClient } from "@/lib/supabase/public";
import { LabPanel } from "@/components/admin/orders/lab-panel";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Ensayo de domicilio · Tetsu Burger",
  robots: { index: false, follow: false },
};
export default async function Page() {
  const { data } = await createPublicClient()
    .from("products")
    .select("id,name,price")
    .eq("is_active", true)
    .order("name");
  return <LabPanel products={data ?? []} guest />;
}
