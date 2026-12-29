import { useLayoutEffect, useRef, useState } from "react";
import { useDojoStore, type UserDeck } from "../../services/dojoStore";

type Leave = () => void;
type Patch = Partial<Pick<UserDeck, "cards" | "format" | "name">>;

function changed(base: UserDeck | null, draft: UserDeck | null) {
  if (!base || !draft) return false;
  if (base.name !== draft.name || base.format !== draft.format) return true;
  if (base.cards === draft.cards) return false;
  if (base.cards.length !== draft.cards.length) return true;
  const counts = new Map(base.cards.map((card) => [card.printId, card.count]));
  return draft.cards.some((card) => counts.get(card.printId) !== card.count);
}

function useExitGuard(blocked: boolean, dirty: boolean) {
  const [destination, setDestination] = useState<Leave | null>(null);
  useLayoutEffect(() => {
    if (!dirty && !blocked) return;
    const guard = (leave: Leave) => {
      if (!blocked) setDestination(() => leave);
      else useDojoStore.getState().showToast("请等待当前操作完成。");
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    useDojoStore.setState({ guardBuilderExit: guard });
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      useDojoStore.setState({ guardBuilderExit: null });
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [blocked, dirty]);
  return { destination, cancelExit: () => setDestination(null) };
}

export function useBuilderDraft(initial: UserDeck | null) {
  const [deck, setDeck] = useState(initial);
  const base = useRef(initial);
  const current = useRef(initial);
  const active = useRef(true);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState(0);
  const [saveError, setSaveError] = useState("");
  const returnRoute = useDojoStore((s) => s.builderOrigin?.route);
  const dirty = changed(base.current, deck);
  const busy = saving || pending > 0;
  const { destination, cancelExit } = useExitGuard(busy, dirty);

  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (!current.current && initial) {
      current.current = base.current = initial;
      setDeck(initial);
    }
  }, [initial]);

  const patch = (changes: Patch) => {
    if (!current.current || savingRef.current || !active.current) return;
    current.current = { ...current.current, ...changes };
    setDeck(current.current);
    setSaveError("");
  };

  const runEdit = async (action: () => Promise<void>) => {
    if (savingRef.current) return;
    setPending((n) => n + 1);
    try {
      await action();
    } finally {
      setPending((n) => n - 1);
    }
  };

  const canSave =
    dirty &&
    !busy &&
    Boolean(deck?.name.trim()) &&
    (deck?.cards.reduce((sum, card) => sum + card.count, 0) ?? 0) <= 60;
  const save = async () => {
    const draft = current.current;
    if (!canSave || !draft || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError("");
    try {
      const saved = await useDojoStore.getState().saveBuilderDeck(draft);
      if (!active.current) return;
      base.current = current.current = saved;
      setDeck(saved);
      useDojoStore.getState().showToast("卡组已保存");
      if (destination) destination();
      else if (returnRoute) {
        useDojoStore.setState({ guardBuilderExit: null });
        useDojoStore.getState().setRoute(returnRoute);
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "保存失败，请重试。");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return {
    deck,
    patch,
    latest: () => current.current,
    runEdit,
    dirty,
    returnRoute,
    destination,
    cancelExit,
    save,
    saving,
    busy,
    canSave,
    saveError,
  };
}
