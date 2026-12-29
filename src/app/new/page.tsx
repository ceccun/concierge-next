import type { Metadata } from "next";
import { NewCall } from "@/components/NewCall";
import { Shell } from "@/components/Shell";
import { knownName } from "@/lib/server/name";

export const metadata: Metadata = { title: "New call" };

export default async function Page({ searchParams }: PageProps<"/new">) {
  const { later } = await searchParams;
  return (
    <Shell>
      <NewCall name={(await knownName()) ?? ""} later={later !== undefined} />
    </Shell>
  );
}
