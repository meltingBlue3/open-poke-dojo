import {
  type EngineTx,
  attachmentOps,
  combatOps,
  flowOps,
  zonesOps,
} from "../effects/operations.js";
import { evaluateValueExpr, needsOpponentHandInspection } from "../domain/expr.js";
import { executingAttack, copyableAttacks, Unresolved } from "../modifiers/rules.js";
import { attacks } from "../modifiers/index.js";
import { checkpoint } from "./turn.js";
import { other, type AttackSlotDefinition } from "../domain/content.js";
import type { InPlayEntityRecord } from "../state/model.js";
import { top } from "../state/queries.js";
import { resolve, finishAttack, hit } from "./resolution.js";

function failsDeclaration(tx: EngineTx, e: InPlayEntityRecord, move: AttackSlotDefinition) {
  const s = tx.s,
    x = e.conditions.exclusive;
  const failed = move.externalCheck && !flowOps.flip(tx, "external");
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
export function attack(tx: EngineTx, id: string) {
  const s = tx.s;
  flowOps.setWindow(tx, "A1");
  flowOps.setWindow(tx, "A2");
  const e = s.players[s.current].active!,
    move = attacks(s, e).find((a) => a.id === id);
  if (!move) throw Error("invalid attack slot");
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
  if (move.copyOpponentAttack || move.copyOwnBenchAttack)
    return flowOps.request(tx, {
      kind: move.copyOwnBenchAttack ? "copy_bench_attack" : "copy_attack",
      move: id,
    });
  return executeMove(tx, id, move);
}

export function copyAttack(tx: EngineTx, id: string, index: number) {
  const declared = executingAttack(tx.s, id)?.declared;
  if (!declared) throw Error("missing declared attack");
  const { source, body } = copyableAttacks(tx.s, declared)[index]!;
  if (body.powerKind === "vstar" || body.externalCheck)
    throw new Unresolved("copy_attack", [id, body.id]);
  if (body.powerKind) flowOps.power(tx, body.powerKind, body.id, source);
  flowOps.copyAttack(tx, source, body.id);
  return executeMove(tx, id, body);
}

// A borrowed attack replaces the text, not the user or the A1 declaration.
function executeMove(tx: EngineTx, id: string, move: AttackSlotDefinition) {
  const s = tx.s,
    target = other(s.current),
    e = s.players[s.current].active!;
  if (needsOpponentHandInspection(move)) zonesOps.inspectRivalHand(tx);
  if (move.discardBefore && e.attachments.length) attachmentOps.detach(tx, e, 0);
  if (move.requiresSupporter && s.progress.supporter !== move.requiresSupporter)
    return finishAttack(tx);
  if (move.failOnTails || move.coinDamageUntilTails || move.coinDamage) {
    const spec = move.coinDamage?.count ?? 1;
    const count =
      typeof spec === "number"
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
    flowOps.beginCoins(tx, { kind: "coins", count }, !!move.coinDamageUntilTails);
    if (!flowOps.coins(tx)) return;
    return afterCoin(tx, id);
  }
  if (move.rpsDamage)
    return flowOps.request(tx, { kind: "rps", reward: "damage", move: id, round: 1 });
  flowOps.setWindow(tx, "A4");
  if (move.prizeOrEnergyDamage) {
    const { kind: mode, attribute } = move.prizeOrEnergyDamage;
    flowOps.pushFrame(tx, [{ kind: "select_attack_resource", mode, attribute }], [top(e)], "A4");
    return resolve(tx);
  }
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
export function afterCoin(tx: EngineTx, id: string) {
  flowOps.failure(tx);
  const group = tx.s.progress.pendingCoin!;
  const flips = group.rounds[group.activeRoundIndex]!.flips;
  const move = executingAttack(tx.s, id)!.body;
  const coinDamage = move.coinDamageUntilTails ?? move.coinDamage;
  if (coinDamage)
    return hit(tx, id, move.damage + flips.filter((flip) => flip.adopted).length * coinDamage.per);
  if (!flips[0]!.adopted) return finishAttack(tx);
  return hit(tx, id);
}
