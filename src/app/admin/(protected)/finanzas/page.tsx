import { FinanceScreen } from "@/components/admin/finance-screen";

export const dynamic = "force-dynamic";
export const metadata = { title: "Finanzas · TETSU BURGER Admin" };

export default function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <FinanceScreen searchParams={searchParams} />;
}
