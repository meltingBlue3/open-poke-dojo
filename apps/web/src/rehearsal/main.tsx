import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { RehearsalSessionSchema } from "@open-poke-dojo/protocol/client";
import { setCardArtResolver } from "@open-poke-dojo/ui";
import { Emblem } from "../components/Brand";
import { client, message, signIn, type Session, type Observer } from "./api";
import { Board } from "./Board";
import { Lobby } from "./Lobby";
import "../index.css";
import "./style.css";

// No public artwork revision has been approved for this registry. Never
// consult legacy aliases, a global CDN fallback or an unscoped asset path.
setCardArtResolver(() => null);
const identity = "opd-rehearsal-session-v2";
function restore() {
  try {
    return RehearsalSessionSchema.parse(JSON.parse(sessionStorage.getItem(identity) ?? "null"));
  } catch {
    return;
  }
}

function Workspace({ session, signOut }: { session: Session; signOut: () => void }) {
  const [hash, setHash] = useState(location.hash);
  const api = useMemo(() => client(session.token), [session.token]);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const match =
    /^#(match|replay)\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?:\/(A|B|spectator))?$/u.exec(
      hash,
    );
  if (match)
    return (
      <Board
        key={hash}
        api={api}
        id={match[2]!}
        as={match[1] === "replay" ? "replay" : ((match[3] as Observer) ?? "A")}
      />
    );
  return <Lobby api={api} trainerId={session.trainerId} signOut={signOut} />;
}

function Rehearsal() {
  const [session, setSession] = useState(restore);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function enter() {
    setBusy(true);
    try {
      const user = await signIn();
      sessionStorage.setItem(identity, JSON.stringify(user));
      setSession(user);
      setError("");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (session)
    return (
      <Workspace
        session={session}
        signOut={() => {
          sessionStorage.removeItem(identity);
          setSession(undefined);
          location.hash = "";
        }}
      />
    );
  return (
    <main className="rehearsal rh-center">
      <section className="rh-panel rh-enter">
        <div className="logo">
          <Emblem />
        </div>
        <h1>Open Poké Dojo</h1>
        <h2>双边试牌 · 隔离演练</h2>
        <p>使用本标签页的临时账号，演练卡组与对局仅保存在演练库中。</p>
        {error && <p role="alert">{error}</p>}
        <button className="btn btn-y" disabled={busy} onClick={() => void enter()}>
          进入演练
        </button>
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Rehearsal />);
