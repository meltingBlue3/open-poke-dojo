import { ENDING_PRIZE_BUDGET_MS } from "../../../hooks/battle/fx/timing";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { CardBackSvg, CardFace, EnergyIcon, getAttributeMeta, UiIcon } from "@open-poke-dojo/ui";
import type { Flight, Pulse } from "../../../hooks/battle/fx/motion";
import type { Owner } from "../../../hooks/battle/fx/transition";
import type { BattleScreenModel } from "../screen/battleBoardModel";
import type { Box, Layout } from "./geometry";
import flightStyles from "./flight.module.css";
import feedback from "./feedback.module.css";

function back(model: BattleScreenModel, owner: Owner) {
  return owner === "self" ? model.account.cosmetics.cardBackId : model.opponentBack;
}

function PulseMark({
  pulse,
  model,
  point,
}: {
  pulse: Pulse;
  model: BattleScreenModel;
  point: Box;
}) {
  const { kind, text, delay = 0 } = pulse;
  const style = {
    top: point.y,
    left: point.x,
    width: point.width,
    height: point.height,
    "--delay": `${delay}ms`,
  } as CSSProperties;
  return (
    <div className={feedback.pulse} data-fx={kind} data-anchor={pulse.at} style={style}>
      {kind === "shuffle" && (
        <>
          {[0, 1].map((i) => (
            <CardBackSvg
              key={i}
              className={feedback.copy ?? ""}
              style={{ position: "absolute" }}
              backId={back(model, pulse.at.startsWith("self") ? "self" : "opp")}
            />
          ))}
        </>
      )}
      {kind === "block" && (
        <UiIcon name="shield" size={Math.min(44, point.width * 0.67)} strokeWidth={2.4} />
      )}
      {text && <strong className={feedback.label}>{text}</strong>}
    </div>
  );
}

function endpoint(flight: Flight, point: Box) {
  const { x, y, width, height } = point;
  switch (flight.kind) {
    case "tool":
      return { x: x + width * 0.34, y: y + height * 0.26, width: width * 0.47 };
    case "energy":
      return { x, y: y + height * 0.47, width: 16 };
    case "lost":
      return { x, y, width: 10 };
    default:
      return point;
  }
}

function pathStyle(flight: Flight, start: Box, end: Box, layout: Layout) {
  const { scale, portrait, boxes } = layout;
  const target = endpoint(flight, end);
  const showcase = flight.kind === "trainer";
  const fixed = flight.kind === "counter" || flight.kind === "energy";
  const width = fixed
    ? 21 * scale
    : Math.max(start.width, target.width, (portrait ? 54 : 86) * scale);
  const size = (w: number) => (fixed ? 1 : w / width);
  const mid = showcase ? boxes.get("center") : null;
  const arc = Math.min(64 * scale, Math.hypot(start.x - target.x, start.y - target.y) * 0.21);
  const viaX = mid?.x ?? (start.x + target.x) / 2;
  const viaY = mid?.y ?? Math.max(width * 0.7, (start.y + target.y) / 2 - arc);
  const point = (x: number, y: number, ratio: number) =>
    `translate3d(${x}px,${y}px,0) scale(${ratio})`;
  return {
    width,
    "--start": point(start.x, start.y, size(start.width)),
    "--via": point(viaX, viaY, 1),
    "--end": point(target.x, target.y, size(target.width)),
    "--delay": `${flight.delay ?? 0}ms`,
    "--energy-color": getAttributeMeta(flight.code).hex,
  } as CSSProperties;
}

function FlightArt({ flight, model }: { flight: Flight; model: BattleScreenModel }) {
  if (flight.kind === "counter") return <i className={flightStyles.counter} />;
  if (flight.kind === "energy")
    return <EnergyIcon code={getAttributeMeta(flight.code).code} size={24} />;
  const card = flight.print ? model.catalog[flight.print] : undefined;
  const face = card && <CardFace card={card} width="100%" density="micro" />;
  const reverse = <CardBackSvg backId={back(model, flight.owner)} />;
  if (!card) return reverse;
  if (!["draw", "prize", "reveal", "opening"].includes(flight.kind)) return face;
  return (
    <div className={flightStyles.flip}>
      <div className={flightStyles.back}>{reverse}</div>
      <div className={flightStyles.face} data-flip-face>
        {face}
      </div>
    </div>
  );
}

function FlightPath({
  flight,
  model,
  layout,
}: {
  flight: Flight;
  model: BattleScreenModel;
  layout: Layout;
}) {
  const start =
    (flight.previous && model.fx.first?.boxes.get(flight.from)) || layout.boxes.get(flight.from);
  const end =
    (flight.previousTarget && model.fx.first?.boxes.get(flight.to)) || layout.boxes.get(flight.to);
  if (!start || !end) return null;
  return (
    <>
      <div
        className={flightStyles.flight}
        data-fx={flight.kind}
        data-from={flight.from}
        data-to={flight.to}
        style={pathStyle(flight, start, end, layout)}
      >
        <FlightArt flight={flight} model={model} />
      </div>
      {flight.impact && (
        <span
          className="field-dmg-float"
          style={
            {
              top: start.y - start.height * 0.25,
              left: start.x,
              "--impact-delay": `${flight.impact.delay ?? 0}ms`,
            } as CSSProperties
          }
        >
          {flight.impact.text}
        </span>
      )}
    </>
  );
}

export function BattleFxLayer({ model }: { model: BattleScreenModel }) {
  const { fx } = model;
  const layout = fx.last;
  if (!layout || (!fx.flights.length && !fx.pulses.length)) return null;
  return createPortal(
    <div
      key={fx.key}
      data-testid="battle-fx"
      className={flightStyles.layer + " " + feedback.layer}
      data-ending={model.view.result ? "true" : undefined}
      aria-hidden="true"
      inert
      style={
        {
          "--fx-speed": fx.speed,
          "--fx-scale": layout.scale,
          "--ending-prize": ENDING_PRIZE_BUDGET_MS + "ms",
        } as CSSProperties
      }
    >
      {fx.flights.map((flight, i) => (
        <FlightPath key={i} flight={flight} model={model} layout={layout} />
      ))}
      {fx.pulses.map((pulse, i) => {
        const point = layout.boxes.get(pulse.at);
        return point && <PulseMark key={i} pulse={pulse} model={model} point={point} />;
      })}
    </div>,
    document.body,
  );
}
