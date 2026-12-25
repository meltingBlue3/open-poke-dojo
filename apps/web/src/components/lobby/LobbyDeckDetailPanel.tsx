import { CatalogRecovery } from "../CatalogRecovery";
import type { LobbyModel } from "./useLobbyState";
import { EmptyDeckDetail } from "./EmptyDeckDetail";
import { ReadyDeckDetail } from "./ReadyDeckDetail";

export function LobbyDeckDetailPanel({ model }: { model: LobbyModel }) {
  const { format, profile, profileReady, inspectedDeck, inspectedLegality, inspectedBreakdown } =
    model;
  if (!inspectedDeck || !inspectedLegality || !inspectedBreakdown) {
    return <EmptyDeckDetail model={model} />;
  }
  if (inspectedDeck.format === format && !profileReady) {
    return (
      <section className="catalog-load-state" role={profile.isError ? "alert" : "status"}>
        {profile.isError ? (
          <>
            <CatalogRecovery error={profile.error} retry={() => void profile.refetch()} />
          </>
        ) : (
          "正在加载当前赛制…"
        )}
      </section>
    );
  }
  return (
    <ReadyDeckDetail model={{ ...model, inspectedDeck, inspectedLegality, inspectedBreakdown }} />
  );
}
