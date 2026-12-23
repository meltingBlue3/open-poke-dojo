import { CatalogChanged } from "../services/catalog";

export function CatalogRecovery({ error, retry }: { error: unknown; retry: () => void }) {
  if (error instanceof CatalogChanged)
    return (
      <>
        赛制目录已更新，请刷新页面后重新选择。未保存的编辑可能丢失。
        <button type="button" onClick={() => window.location.reload()}>
          刷新目录
        </button>
      </>
    );
  return (
    <>
      无法加载所选赛制。
      <button type="button" onClick={retry}>
        重试
      </button>
    </>
  );
}
