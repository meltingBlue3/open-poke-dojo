const script = (tag, id) => ({ tag, fields: { script: id } });

export function matchPassiveTemplate(t) {
  if (/^这只宝可梦[，,]?不受到对手宝可梦所使用招式的效果影响。$/u.test(t))
    return script("attack_effect_protection", "std.cover-protection");
  const reduction =
    /^只要这只宝可梦在场上[，,]自己所有的宝可梦[，,]受到对手宝可梦的招式的伤害「-([1-9]\d*0)」。$/u.exec(
      t,
    );
  if (reduction && Number.isSafeInteger(Number(reduction[1])))
    return {
      tag: "own_board_damage_reduction",
      fields: {
        staticModifiers: [
          {
            kind: "damage_in",
            scope: "own_board",
            delta: -Number(reduction[1]),
            opponentAttackOnly: true,
          },
        ],
      },
    };
  if (/^这只宝可梦[，,]?不受到对手「宝可梦【ex】・【V】」的招式的伤害。$/u.test(t))
    return script("ex_v_damage_protection", "std.block-ex-v-damage");
  const condition =
    /^当这只宝可梦[，,]?在战斗场上受到对手宝可梦的招式的伤害时[，,](?:会)?令使用了招式的宝可梦陷入【(灼伤|中毒)】状态。$/u.exec(
      t,
    );
  if (condition)
    return script(
      "retaliation_condition",
      condition[1] === "灼伤" ? "std.retaliate-burn" : "std.retaliate-poison",
    );
  if (
    /^当这只宝可梦的HP为全满的状态下[，,]这只宝可梦受到招式的伤害而【昏厥】时[，,]这只宝可梦不会【昏厥】[，,]而是以剩余HP为「10」的状态留在场上。$/u.test(
      t,
    )
  )
    return script("full_hp_survival", "survive");
  return null;
}

export function matchDamageHealingTemplate(t, raw) {
  if (
    !/^回复这只宝可梦与给对手战斗宝可梦造成的伤害相同数值的HP。$/u.test(t) ||
    typeof raw !== "string" ||
    !/^[1-9]\d*$/u.test(raw) ||
    !Number.isSafeInteger(Number(raw))
  )
    return null;
  return {
    tag: "heal_actual_damage",
    fields: {
      damage: Number(raw),
      a5Effect: [{ kind: "behavior", id: "std.heal-actual-active-damage" }],
    },
  };
}
