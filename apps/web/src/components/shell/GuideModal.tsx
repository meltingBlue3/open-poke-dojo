import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { UiIcon } from "@open-poke-dojo/ui";
import styles from "./ShellInfoModals.module.css";

interface GuideEntry {
  title: string;
  desc: string;
  keys?: readonly string[];
}

const BATTLE_GUIDE: readonly GuideEntry[] = [
  {
    title: "出牌与瞄准目标",
    desc: "桌面端点击或拖拽手牌至高亮目标区域释放；移动端可点选或斜向上滑出牌，近水平滑动则顺滑浏览溢出手牌。",
  },
  {
    title: "实体叠层与卡面放大",
    desc: "桌面端右键、移动端长按场上任意宝可梦，可查看当前形态、完整进化链、宝可梦道具与附着能量集合；单击卡面即可 3D 放大预览。",
  },
  {
    title: "原位分配伤害指示物",
    desc: "进入分配伤害提示时，桌面端在目标卡面左键 +1 / 右键 -1；移动端点击整卡 +1，点击右上角减号按钮 -1。",
  },
  {
    title: "看场透视与横向滚轮",
    desc: "牌库检索、弃牌区或奖赏弹窗开启时，可随时切换「看场」核对场面；手牌或弃牌托盘溢出时，滚轮向下即可向右浏览。",
  },
  {
    title: "纯净战斗场与双边试牌",
    desc: "桌面端可收起右侧栏进入全宽纯净棋盘；双边试牌支持自动切换待行动席位，单人流畅演练对局展开与内战。",
  },
];

const SHORTCUT_GUIDE: readonly GuideEntry[] = [
  {
    title: "检索 / 奖赏弹窗看场切换",
    desc: "在牌库检索、奖赏卡、弃牌或复制招式弹窗开启时，快速隐藏弹窗查看当前战场，再按一次返回选择。",
    keys: ["Tab"],
  },
  {
    title: "关闭最顶层弹窗或抽屉",
    desc: "依次关闭卡图放大镜、操作浮层、筛选抽屉、复盘时间线或取消构筑器卡组改名。",
    keys: ["Esc"],
  },
  {
    title: "实体集合预览切卡",
    desc: "在场上宝可梦的实体集合预览窗中，逐张浏览当前形态、进化底座、道具与附着能量。",
    keys: ["←", "→"],
  },
  {
    title: "构筑器快速操作",
    desc: "桌面端右键卡组中的任意卡牌可快速减 1 张；名称输入框回车立即确认；合法 60 张卡组可随时点击「起手试抽」检验 7 张起手与 6 张奖赏。",
    keys: ["Enter"],
  },
  {
    title: "随时呼出操作指南",
    desc: "在非文本输入状态下按下问号键即可打开本指南弹窗。",
    keys: ["?"],
  },
];

export function GuideModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<"battle" | "shortcuts">("battle");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const items = tab === "battle" ? BATTLE_GUIDE : SHORTCUT_GUIDE;

  return createPortal(
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="guide-modal-title"
      data-testid="guide-modal"
      onClick={onClose}
    >
      <div className={styles.card} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <div className={styles.headTitle}>
            <span className={styles.headIcon} aria-hidden="true">
              <UiIcon name="book-open" size={18} />
            </span>
            <div>
              <h2 id="guide-modal-title">操作指南与快捷键</h2>
              <p>双端交互手势、棋盘直操与常用快捷键一览</p>
            </div>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            aria-label="关闭操作指南"
            onClick={onClose}
          >
            <UiIcon name="close" size={16} />
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.tabs} role="tablist" aria-label="指南分类">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "battle"}
              data-testid="guide-tab-battle"
              className={`${styles.tabBtn} ${tab === "battle" ? styles.isActive : ""}`}
              onClick={() => setTab("battle")}
            >
              <UiIcon name="swords" size={14} />
              <span>对战手势与交互</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "shortcuts"}
              data-testid="guide-tab-shortcuts"
              className={`${styles.tabBtn} ${tab === "shortcuts" ? styles.isActive : ""}`}
              onClick={() => setTab("shortcuts")}
            >
              <UiIcon name="keyboard" size={14} />
              <span>快捷键与构筑技巧</span>
            </button>
          </div>

          <ul className={styles.guideList}>
            {items.map((item) => (
              <li key={item.title} className={styles.guideItem}>
                <div className={styles.guideItemCopy}>
                  <b>{item.title}</b>
                  <span>{item.desc}</span>
                </div>
                {item.keys && (
                  <span className={styles.kbdGroup}>
                    {item.keys.map((k) => (
                      <kbd key={k} className={styles.kbd}>
                        {k}
                      </kbd>
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>,
    document.body,
  );
}
