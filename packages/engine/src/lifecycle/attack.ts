import { getCardScript } from "../behaviors/registry.js";
import { readView } from "../behaviors/view.js";
import { withRuleOps } from "../behaviors/mutation.js";
import { type EngineTx, combatOps, flowOps, zonesOps } from "../effects/operations.js";
import { evaluateValueExpr, needsOpponentHandInspection } from "../domain/expr.js";
import { executingAttack, copyableAttacks, Unresolved } from "../modifiers/rules.js";
import { attacks, values, topCopy } from "../modifiers/index.js";
import { checkpoint } from "./turn.js";
import { other, scriptParams, type AttackSlotDefinition } from "../domain/content.js";
import type { InPlayEntityRecord } from "../state/model.js";
import { top } from "../state/queries.js";
import { resolve, finishAttack, hit } from "./resolution.js";

function failsDeclaration(tx: EngineTx, e: InPlayEntityRecord, move: AttackSlotDefinition) {
  const s = tx.s,
    x = e.conditions.exclusive;
  const check = move.script && getCardScript(move.script, s.behaviors).declarationCheck;
  const failed = check && !flowOps.flip(tx, check);
  if (failed || (x?.kind === "confusion" && !flowOps.flip(tx, "confusion"))) {
    if (!failed && x?.kind === "confusion") {
      if (s.config.rules.granular) {
        flowOps.pause(tx, { kind: "confusion", target: e.id, count: x.selfDamageCounters });
        return true;
      }
      combatOps.counters(tx, s.current, x.selfDamageCounters);
    }
    flowOps.closeChain(tx);
    flowOps.setWindow(tx, "A7");
    checkpoint(tx);
    return true;
  }
  return false;
}
function failedDelay(tx: EngineTx) {
  flowOps.closeChain(tx);
  flowOps.setWindow(tx, "A7");
  checkpoint(tx);
}
function beginDelayedCheck(tx: EngineTx, id: string) {
  flowOps.failure(tx, id);
  flowOps.beginCoins(tx, { kind: "coins", count: 1 });
  if (flowOps.coins(tx)) afterCoin(tx, id);
}
export function attack(tx: EngineTx, id: string) {
  const s = tx.s;
  flowOps.setWindow(tx, "A1");
  flowOps.setWindow(tx, "A2");
  const e = s.players[s.current].active!,
    move = attacks(s, e).find((a) => a.id === id);
  if (!move) throw Error("invalid attack slot");
  if (values(s, s.current, "attack_coin_flip", e, id).length) return beginDelayedCheck(tx, id);
  declareMove(tx, id);
}
function declareMove(tx: EngineTx, id: string): void {
  const s = tx.s,
    e = s.players[s.current].active!;
  const move = attacks(s, e).find((a) => a.id === id)!;
  if (failsDeclaration(tx, e, move)) return;
  combatOps.attack(tx, id, move.grant?.card ?? top(e), !!move.grant);
  if (move.borrowed) flowOps.copyAttack(tx, move.borrowed.source, move.borrowed.slot);
  if (move.powerKind)
    flowOps.power(
      tx,
      move.powerKind,
      move.borrowed?.slot ?? id,
      move.borrowed?.source ?? move.grant?.card ?? top(e),
      move.grant?.id,
    );
  flowOps.setWindow(tx, "A3");
  if (topCopy(s, move)) {
    flowOps.discardTop(tx);
    if (!copyableAttacks(s, move).length) {
      flowOps.recordExecution(tx, move);
      return finishAttack(tx);
    }
    return flowOps.request(tx, { kind: "copy_attack", move: id });
  }
  if (move.copy)
    return flowOps.request(tx, {
      kind: move.copy.from === "bench" ? "copy_bench_attack" : "copy_attack",
      move: id,
    });
  return executeMove(tx, id, move.borrowed ? executingAttack(s, id)!.body : move);
}

export function copyAttack(tx: EngineTx, id: string, index: number) {
  const declared = executingAttack(tx.s, id)?.declared;
  if (!declared) throw Error("missing declared attack");
  const { source, body } = copyableAttacks(tx.s, declared)[index]!;
  if (
    body.powerKind === "vstar" ||
    (body.script && getCardScript(body.script, tx.s.behaviors).declarationCheck)
  )
    throw new Unresolved("copy_attack", [id, body.id]);
  if (body.powerKind) flowOps.power(tx, body.powerKind, body.id, source);
  flowOps.copyAttack(tx, source, body.id);
  return executeMove(tx, id, body);
}

// A borrowed attack replaces the text, not the user or the A1 declaration.
function executeMove(tx: EngineTx, id: string, move: AttackSlotDefinition): void {
  const s = tx.s,
    target = other(s.current),
    e = s.players[s.current].active!;
  flowOps.recordExecution(tx, move);
  if (needsOpponentHandInspection(move)) zonesOps.inspectRivalHand(tx);
  const hook = move.script && getCardScript(move.script, s.behaviors).didDeclareAttack;
  if (
    hook &&
    withRuleOps(tx, (ops) =>
      hook({
        ...readView({ s, user: e, move, params: scriptParams(move.script) }),
        seat: s.current,
        ops,
        declaredId: id,
      }),
    ) === "yield"
  )
    return;
  if (move.requirements?.supporter && s.progress.supporter !== move.requirements?.supporter)
    return finishAttack(tx);
  if (move.coin) {
    const spec = move.coin === "fail_on_tails" ? 1 : move.coin.count;
    const count =
      spec === "until_tails"
        ? 1
        : typeof spec === "number"
          ? spec
          : Math.max(
              0,
              evaluateValueExpr(
                s,
                { user: e, declared: executingAttack(s, id)!.declared, seat: s.current },
                spec,
              ),
            );
    if (count <= 0) return hit(tx, id, move.damage);
    flowOps.failure(tx, id);
    flowOps.beginCoins(tx, { kind: "coins", count }, spec === "until_tails");
    if (!flowOps.coins(tx)) return;
    return afterCoin(tx, id);
  }
  flowOps.setWindow(tx, "A4");
  if (move.preDamageEffect) {
    flowOps.pushFrame(tx, move.preDamageEffect, [top(e)], "A4");
    return resolve(tx);
  }
  if (move.preDamageSwitch) {
    if (!s.players[target].bench.length) return finishAttack(tx);
    return flowOps.request(tx, {
      kind: "switch",
      move: id,
      seat: move.preDamageSwitch === "self" ? s.current : target,
    });
  }
  hit(tx, id);
}
export function afterCoin(tx: EngineTx, id: string): void {
  flowOps.failure(tx);
  const group = tx.s.progress.pendingCoin!;
  const flips = group.rounds[group.activeRoundIndex]!.flips;
  if (tx.s.window === "A2") {
    if (!flips[0]!.adopted) return failedDelay(tx);
    return declareMove(tx, id);
  }
  const move = executingAttack(tx.s, id)!.body;
  const coinDamage = move.coin;
  if (coinDamage && coinDamage !== "fail_on_tails")
    return hit(tx, id, move.damage + flips.filter((flip) => flip.adopted).length * coinDamage.per);
  if (!flips[0]!.adopted) return finishAttack(tx);
  return hit(tx, id);
}
