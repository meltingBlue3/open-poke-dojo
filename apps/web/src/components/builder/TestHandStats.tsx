import type { BuilderModel } from "./useDeckBuilderState";

export function TestHandStats({
  model,
}: {
  model: BuilderModel & { testSession: NonNullable<BuilderModel["testSession"]> };
}) {
  const { testSession, statsSummary } = model;
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 8,
        alignItems: "center",
        justifyContent: "space-between",
        padding: "10px 12px",
        borderRadius: 12,
        backgroundColor: "var(--surface2)",
      }}
    >
      <span
        data-testid="test-hand-status"
        style={{
          fontSize: 12.5,
          fontWeight: 800,
          color: testSession.isMandatoryMulligan ? "var(--coral-d)" : "var(--mint-d)",
        }}
      >
        {testSession.isMandatoryMulligan
          ? "本次起手无基础宝可梦，需触发重抽（Mulligan）"
          : `起手含 ${testSession.basicIndices.length} 张基础宝可梦，可直接开局`}
      </span>
      {statsSummary && (
        <span style={{ fontSize: 12, color: "var(--ink2)", fontWeight: 700 }}>
          100 次模拟基础率 {Math.round(statsSummary.basicRate * 100)}% · 平均基础{" "}
          {statsSummary.averageOpeningBasics.toFixed(1)} 张
        </span>
      )}
    </div>
  );
}
