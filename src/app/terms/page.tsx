import type { Metadata } from "next";
import { Shell } from "@/components/Shell";
import { LinkButton } from "@/components/ui";

export const metadata: Metadata = { title: "Terms" };

export default function Page() {
  return (
    <Shell single>
      <h1 className="title">Terms</h1>
      <div className="prose">
        <p>The full terms aren&apos;t published yet. Until they are, please keep to these:</p>
        <ul>
          <li>Tell people when Concierge is listening. In some places you need their permission first.</li>
          <li>Check anything important. Captions, cards and notes are written by software and can be wrong.</li>
          <li>Don&apos;t use Concierge to break the law or to harass anyone.</li>
        </ul>
      </div>
      <div className="row">
        <LinkButton href="/" tone="soft">
          Back to home
        </LinkButton>
      </div>
    </Shell>
  );
}
