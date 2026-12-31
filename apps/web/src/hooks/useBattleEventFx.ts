import { useContext, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  boardNodes,
  measureBoard,
  prizeChoices,
  withPrizeChoices,
  type Layout,
} from "../components/battle/fx/geometry";
import {
  playBoardMotion,
  resolveHandFlights,
  type MotionHandle,
} from "../components/battle/fx/boardMotion";
import type { Action, Decision, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { BattleCatalog } from "../utils/battleHud";
import { BattleAudioContext, battleSounds } from "../audio/battleSounds";
import { combatMotion } from "./battle/fx/combat";
import { counterMotion } from "./battle/fx/counters";
import { fieldMotion } from "./battle/fx/field";
import { zoneMotion } from "./battle/fx/zones";
import { battleSpeed } from "./battle/fx/timing";
import { openingFlights } from "./battle/fx/lifecycle";
import type { Motion } from "./battle/fx/motion";
import { extractIncrementalBattleFx } from "./battle/fx/feedback";
import { damageMaps, relative, transition } from "./battle/fx/transition";
export {
  extractIncrementalBattleFx,
  type OpponentSpotlightState,
  type CoinFlipFxState,
} from "./battle/fx/feedback";

export function planBattleFx(
  previous: BattleViewEnvelope,
  envelope: BattleViewEnvelope,
  seat: SeatId,
  catalog: BattleCatalog,
  command?: Action | Decision,
) {
  const tx = transition(previous, envelope, seat, catalog, command);
  const feedback = extractIncrementalBattleFx({
    newEvents: tx.events,
    seat,
    envelope,
    catalog,
    ...damageMaps(tx.sides),
    sameSeat: tx.sameSeat,
    damageTargets: tx.damageTargets,
    seqKey: tx.seqKey,
  });
  const motion: Motion = {
    floats: feedback.floats,
    departingFloats: feedback.departingFloats,
    pulses: [],
    flights: [],
    moves: [],
  };
  const attack = combatMotion(tx, motion);
  counterMotion(tx, motion);
  fieldMotion(tx, motion);
  zoneMotion(tx, motion);
  const { view } = envelope;
  const turn =
    !view.prompt &&
    !view.waiting &&
    !view.result &&
    view.current !== null &&
    (previous.view.turn !== view.turn || previous.view.current !== view.current);
  const sounds = battleSounds(tx, motion, Boolean(command), turn);
  return { ...feedback, ...motion, attack, turn, sounds, key: tx.seqKey };
}

type Plan = ReturnType<typeof planBattleFx> & { frame?: string; first?: Layout; last?: Layout };
type Submitted = { intent: Action | Decision; prizes?: ReturnType<typeof prizeChoices> };
type Seen = { envelope: BattleViewEnvelope; layout: Layout; key: string };

function originLayout(
  prior: Seen | null,
  last: Layout,
  seat: SeatId,
  sameLayout: boolean,
  submitted?: Submitted,
) {
  const layout = prior && sameLayout ? prior.layout : last;
  const prompt = prior?.envelope.prompt;
  if (!prompt || !submitted?.prizes) return layout;
  return withPrizeChoices(
    layout,
    relative(prompt.targetSeat ?? prompt.seat, seat),
    submitted.prizes,
  );
}
const empty: Plan = {
  spotlight: null,
  coinFlip: null,
  floats: {},
  departingFloats: {},
  attack: null,
  turn: false,
  key: "",
  sounds: [],
  pulses: [],
  flights: [],
  moves: [],
};

function newBaseline(
  previous: BattleViewEnvelope,
  envelope: BattleViewEnvelope,
  sameSeat: boolean,
) {
  return (
    previous.matchId !== envelope.matchId ||
    previous.observerRole.role !== envelope.observerRole.role ||
    (sameSeat && previous.observerVersion > envelope.observerVersion)
  );
}

function isSameView(
  previous: BattleViewEnvelope | undefined,
  envelope: BattleViewEnvelope,
  seat: SeatId,
) {
  const sameSeat = previous?.observerRole.role !== "player" || previous.observerRole.seat === seat;
  const unchanged =
    sameSeat &&
    previous?.matchId === envelope.matchId &&
    previous.observerRole.role === envelope.observerRole.role &&
    previous.observerVersion === envelope.observerVersion;
  return { sameSeat, unchanged };
}

function initialFx(envelope: BattleViewEnvelope, seat: SeatId, opening: boolean): Plan {
  if (!opening) return empty;
  const flights = openingFlights(envelope.view, seat);
  const { observerRole, view } = envelope;
  const sounds: Plan["sounds"] = [];
  if (flights.length && observerRole.role !== "public_replay") {
    sounds.push("place");
    if (observerRole.role === "player" && view.current === seat && !view.prompt && !view.waiting) {
      sounds.push("turn");
    }
  }
  return { ...empty, key: "opening", flights, sounds };
}

export interface BattleEventFxOptions {
  envelope: BattleViewEnvelope | null;
  seat: SeatId;
  catalog: BattleCatalog;
  animationSpeed: "standard" | "fast";
  boardRef: RefObject<HTMLDivElement | null>;
  layoutKey: string;
  opening: boolean;
}

export function useBattleEventFx({
  envelope,
  seat,
  catalog,
  animationSpeed,
  boardRef,
  layoutKey,
  opening,
}: BattleEventFxOptions) {
  const playSounds = useContext(BattleAudioContext);
  const [current, setFx] = useState<Plan>(empty);
  const seen = useRef<Seen | null>(null);
  const command = useRef<Submitted | undefined>(undefined);
  const running = useRef<MotionHandle[]>([]);
  const speed = battleSpeed(animationSpeed);
  const frame = envelope
    ? `${envelope.matchId}:${envelope.observerRole.role}:${seat}:${envelope.observerVersion}:${layoutKey}`
    : "";
  // Drop the outgoing classes before measuring a new snapshot. A rapid second
  // hit in the same slot must restart, with no prior perspective's face in DOM.
  const fx = current.frame === frame ? current : empty;

  useLayoutEffect(() => {
    const board = boardRef.current;
    const prior = seen.current;
    if (!board || !envelope) {
      running.current.forEach((handle) => handle.cancel());
      running.current = [];
      seen.current = null;
      command.current = undefined;
      setFx(empty);
      return;
    }
    const { sameSeat, unchanged } = isSameView(prior?.envelope, envelope, seat);
    if (unchanged && prior?.key === layoutKey) return;
    running.current.forEach((handle) => handle.cancel());
    running.current = [];
    const nodes = boardNodes(board);
    const last = measureBoard(board, nodes);
    seen.current = { envelope, layout: last, key: layoutKey };
    const submitted = command.current;
    if (!unchanged) command.current = undefined;
    if (unchanged || (prior && newBaseline(prior.envelope, envelope, sameSeat))) {
      setFx(empty);
      return;
    }
    const rawPlan = prior
      ? planBattleFx(prior.envelope, envelope, seat, catalog, submitted?.intent)
      : initialFx(envelope, seat, opening);
    const plan = {
      ...rawPlan,
      flights: resolveHandFlights(rawPlan.flights, nodes, envelope, seat),
    };
    const first = originLayout(prior, last, seat, sameSeat && prior?.key === layoutKey, submitted);
    running.current = playBoardMotion(
      plan,
      nodes,
      first,
      last,
      speed,
      Boolean(envelope.view.result),
    );
    if (plan.sounds.length) playSounds(plan.sounds, speed);
    setFx({ ...plan, first, last, frame });
  }, [boardRef, envelope, seat, catalog, layoutKey, opening, speed, frame, playSounds]);

  useLayoutEffect(
    () => () => {
      running.current.forEach((handle) => handle.cancel());
      running.current = [];
      seen.current = null;
    },
    [],
  );

  useLayoutEffect(() => {
    if (!fx.key) return;
    const timers = [
      window.setTimeout(() => setFx((last) => ({ ...last, attack: null })), 500 * speed),
      window.setTimeout(
        () =>
          setFx((last) => ({
            ...last,
            floats: {},
            departingFloats: {},
            turn: false,
            pulses: [],
            flights: [],
          })),
        1400 * speed,
      ),
      window.setTimeout(() => setFx((last) => ({ ...last, spotlight: null })), 1600 * speed),
      window.setTimeout(() => setFx(empty), 2400 * speed),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [fx.key, speed]);

  // An intent is only a positioning hint for a subsequent authoritative change.
  function track<T extends Action | Decision>(
    send: (actor: SeatId, intent: T) => Promise<boolean>,
  ) {
    return async (actor: SeatId, intent: T) => {
      command.current = { intent };
      if (intent.kind === "prize" || intent.kind === "choose_option") {
        command.current.prizes = prizeChoices();
      }
      const accepted = await send(actor, intent);
      if (!accepted && command.current?.intent === intent) command.current = undefined;
      return accepted;
    };
  }
  function revealPending(target: EventTarget | null) {
    const pending =
      target instanceof Element ? target.closest<HTMLElement>("[data-fx-pending]") : null;
    if (!pending) return;
    running.current = running.current.filter((handle) => {
      if (handle.target !== pending) return true;
      handle.cancel();
      return false;
    });
  }
  return { ...fx, damageFloats: fx.floats, track, revealPending, speed };
}
