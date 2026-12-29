/** Camera and microphone access, with messages people can act on. */

export type Device = "camera" | "microphone";

export async function openDevice(kind: Device): Promise<MediaStreamTrack> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(`This page can't use your ${kind}. Open Concierge over https.`);
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia(
      kind === "camera"
        ? { video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: "user" } }
        : { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }
    );
    return stream.getTracks()[0];
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "NotAllowedError") {
      throw new Error(`Your browser is blocking the ${kind}. Allow it in the address bar, then try again.`);
    }
    if (name === "NotFoundError") throw new Error(`No ${kind} found.`);
    if (name === "NotReadableError") throw new Error(`Another app is using your ${kind}. Close it, then try again.`);
    throw new Error(`Couldn't start your ${kind}.`);
  }
}

/** Whether people last joined with these on. Kept per browser. */
export function readChoice(kind: Device): boolean {
  try {
    return localStorage.getItem(`cg_${kind}`) !== "off";
  } catch {
    return true;
  }
}

export function saveChoice(kind: Device, on: boolean): void {
  try {
    localStorage.setItem(`cg_${kind}`, on ? "on" : "off");
  } catch {
    // Private windows can refuse. It's only a default.
  }
}

/** The call this device was last in, so that a scanned code can offer to move it. */
export function rememberCall(id: string | null, title?: string): void {
  try {
    if (id) localStorage.setItem("cg_call", JSON.stringify({ id, title }));
    else localStorage.removeItem("cg_call");
  } catch {}
}
