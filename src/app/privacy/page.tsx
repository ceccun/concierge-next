import type { Metadata } from "next";
import { Shell } from "@/components/Shell";
import { LinkButton } from "@/components/ui";

export const metadata: Metadata = { title: "Privacy" };

export default function Page() {
  return (
    <Shell single>
      <h1 className="title">Privacy</h1>
      <div className="prose">
        <p>What Concierge does with a call, in plain words.</p>
        <h2>What&apos;s kept</h2>
        <ul>
          <li>The name you type, and the calls you were in.</li>
          <li>If Concierge was listening: the words people said, and the cards and notes made from them.</li>
          <li>Chat messages.</li>
        </ul>
        <p>Audio and video are not recorded. Sound is held for a few seconds while it&apos;s turned into words, then dropped.</p>
        <h2>Who can read it</h2>
        <p>
          The people who were let into the call, on the devices they joined from. Questions you ask Concierge, and its answers,
          are shown only to you and aren&apos;t kept.
        </p>
        <h2>Who handles it for us</h2>
        <ul>
          <li>DroidHub Cloud carries the sound, the pictures and the live messages between people.</li>
          <li>
            OpenRouter passes speech to a Whisper model and text to a DeepSeek model. We ask it to use only providers that
            don&apos;t keep or train on what they&apos;re sent.
          </li>
          <li>Wikipedia is asked about unusual words that come up. It gets the word, and nothing about you or the call.</li>
        </ul>
        <h2>When Concierge listens</h2>
        <p>
          It shows at the top of the call whenever it&apos;s on. The host can switch it off at any time in People, or start the
          call without the apps that need it.
        </p>
        <h2>Cookies</h2>
        <p>One remembers your name. Each call you join sets one that proves it&apos;s you. There&apos;s no tracking.</p>
      </div>
      <div className="row">
        <LinkButton href="/" tone="soft">
          Back to home
        </LinkButton>
      </div>
    </Shell>
  );
}
