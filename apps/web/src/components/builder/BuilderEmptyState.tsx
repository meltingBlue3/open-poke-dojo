import { UiIcon } from "@open-poke-dojo/ui";
import { EmptyState } from "../EmptyState";
import { ImportDeckModal } from "../ImportDeckModal";
import type { BuilderDraftModel } from "./useDeckBuilderState";

export function BuilderEmptyState({ model }: { model: BuilderDraftModel }) {
  const { setRoute, startNewDeckDraft, importOpen, setImportOpen } = model;
  return (
    <div className="builder-empty-page">
      <header className="builder-header">
        <button
          type="button"
          className="btn btn-line btn-sm builder-back-btn"
          data-testid="builder-back-btn"
          aria-label="返回我的卡组"
          onClick={() => setRoute("decks")}
        >
          <UiIcon name="arrow-left" size={15} />
          <span>我的卡组</span>
        </button>
      </header>
      <EmptyState
        testId="builder-empty-state"
        icon="cards"
        title="还没有可编辑的卡组"
        description="新建一套空白草稿开始挑卡，或粘贴卡表与 OPD2 代码立即导入。"
        actions={[
          {
            label: "新建空白卡组",
            icon: "plus",
            testId: "builder-empty-create-btn",
            onClick: () => startNewDeckDraft(),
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
