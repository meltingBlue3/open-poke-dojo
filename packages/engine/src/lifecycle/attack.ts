import { attackSlots } from "../domain/content.js";
import { other } from "../domain/content.js";
import type { Mutation } from "../effects/mutate.js";
import { pokemon } from "../state/queries.js";
import { calculateDamage } from "../damage/pipeline.js";
import { resolve, finishAttack } from "../effects/interpreter.js";
import { top } from "../state/queries.js";
export function attack(m: Mutation, id: string) {
  const s = m.s,
    target = other(s.current);
  m.window("A1");
  m.attack(id);
  m.window("A2");
  m.window("A3");
  m.window("A4");
  const user = pokemon(s, s.players[s.current].active!),
    defender = pokemon(s, s.players[target].active!);
  const move = attackSlots(user)?.get(id);
  if (!move) throw Error("invalid attack slot");
  m.damage(
    target,
    calculateDamage({
      base: move.damage,
      ...((s.players[target].active!.protections?.preventAttackDamage ??
      defender.protections?.preventAttackDamage)
        ? { prevented: true }
        : {}),
      ...(defender.weakness?.attribute === user.attribute
        ? { weakness: defender.weakness.factor }
        : {}),
      ...(defender.resistance?.attribute === user.attribute
        ? { resistance: defender.resistance.amount }
        : {}),
    }),
  );
  m.window("A5");
  if (move.a5Effect) {
    m.pushFrame(move.a5Effect, [top(s.players[s.current].active!)], "A6");
    resolve(m);
  } else finishAttack(m);
}
