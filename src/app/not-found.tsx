import { Shell } from "@/components/Shell";
import { LinkButton } from "@/components/ui";

export default function NotFound() {
  return (
    <Shell single>
      <h1 className="title">There&apos;s no call here</h1>
      <p>
        Check the link you were sent. Call codes look like <span className="code">bcd-fghj-kmn</span>.
      </p>
      <div className="row">
        <LinkButton href="/">Back to home</LinkButton>
      </div>
    </Shell>
  );
}
