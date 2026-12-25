import { catalog as activeCatalog } from "../../services/catalog";
import { DeckCenterSubNav } from "../../screens/DecksScreen";
import { EmptyState } from "../EmptyState";
import { ImportDeckModal } from "../ImportDeckModal";
import type { BuilderDraftModel } from "./useDeckBuilderState";

export function BuilderEmptyState({ model }: { model: BuilderDraftModel }) {
  const { createDeck, importOpen, setImportOpen } = model;
  return (
    <div style={{ padding: 0, width: "100%", margin: "0 auto" }}>
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 10,
          marginBottom: 20,
        }}
      >
        <DeckCenterSubNav active="builder" />
      </header>
      <EmptyState
        testId="builder-empty-state"
        icon="cards"
        title="还没有可编辑的卡组"
        description="就地新建一套空白卡组开始挑卡，或粘贴卡表或 OPD2 代码立即导入。"
        actions={[
          {
            label: "新建空白卡组",
            icon: "plus",
            testId: "builder-empty-create-btn",
            onClick: () => createDeck("新建测试卡组", activeCatalog.formats[0]!, []),
          },
          {
            label: "导入代码",
            variant: "secondary",
            icon: "import",
            testId: "builder-empty-import-btn",
            onClick: () => setImportOpen(true),
          },
        ]}
      />
      <ImportDeckModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
