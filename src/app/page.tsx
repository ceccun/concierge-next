import { Home } from "@/components/Home";
import { Shell } from "@/components/Shell";
import { knownName } from "@/lib/server/name";

export default async function Page() {
  return (
    <Shell>
      <Home name={await knownName()} />
    </Shell>
  );
}
