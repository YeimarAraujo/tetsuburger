import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { DeliveryPricingPanel } from "@/components/admin/delivery-pricing-panel";
import { Button } from "@/components/ui/button";
import { checkStaff } from "@/features/auth/guard";

export const metadata = { title: "Tarifas de domicilio · TETSU BURGER Admin" };

export default async function PricingSettingsPage() {
  if (!(await checkStaff(true)).ok) notFound();
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 lg:p-6">
      <PageHeader title="Tarifas de domicilio" description="Configura la cocina, las tarifas y la cobertura para cotizar desde el checkout.">
        <Button asChild variant="outline"><Link href="/admin/domiciliarios">Volver a domiciliarios</Link></Button>
      </PageHeader>
      <DeliveryPricingPanel />
    </div>
  );
}
