import { getAttributeMeta } from "./EnergyIcon.js";
import { getTrainerMeta, type CardPresentation } from "./cardFaceTypes.js";

type AttributeMeta = ReturnType<typeof getAttributeMeta>;

function EnergyArtworkSvg({ uid, attr }: { uid: string; attr: AttributeMeta }) {
  return (
    <svg viewBox="0 0 180 250" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id={`${uid}-eg`} cx="50%" cy="48%" r="62%">
          <stop offset="0%" stopColor={attr.lightHex} />
          <stop offset="62%" stopColor={attr.hex} />
          <stop offset="100%" stopColor="#1b2a4a" />
        </radialGradient>
      </defs>
      <rect width="180" height="250" fill={`url(#${uid}-eg)`} />
      <g stroke="#ffffff" strokeOpacity="0.22" strokeWidth="1.6">
        <line x1="90" y1="0" x2="90" y2="250" />
        <line x1="0" y1="125" x2="180" y2="125" />
        <line x1="0" y1="30" x2="180" y2="220" />
        <line x1="180" y1="30" x2="0" y2="220" />
      </g>
      <circle
        cx="90"
        cy="122"
        r="56"
        fill="rgba(255,255,255,0.16)"
        stroke="#ffffff"
        strokeOpacity="0.45"
        strokeWidth="2"
      />
      <circle cx="90" cy="122" r="40" fill="rgba(255,255,255,0.22)" />
    </svg>
  );
}

function TrainerEmblem({ subtype, bar }: { subtype: string | undefined; bar: string }) {
  switch (subtype) {
    case "stadium":
      return (
        <g fill="none" stroke={bar} strokeWidth="3">
          <ellipse cx="90" cy="64" rx="50" ry="20" fill={bar} fillOpacity="0.14" />
          <path d="M52 64V40L90 22L128 40V64" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="90" y1="22" x2="90" y2="84" strokeOpacity="0.45" />
        </g>
      );
    case "supporter":
      return (
        <g>
          <circle cx="90" cy="40" r="16" fill={bar} fillOpacity="0.86" />
          <path d="M58 84C62 64 74 58 90 58C106 58 118 64 122 84Z" fill={bar} fillOpacity="0.72" />
          <path
            d="M72 34L90 24L108 34"
            fill="none"
            stroke="#ffffff"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </g>
      );
    case "pokemon_tool":
      return (
        <g>
          <polygon
            points="90,16 124,42 110,84 70,84 56,42"
            fill={bar}
            fillOpacity="0.2"
            stroke={bar}
            strokeWidth="3"
          />
          <circle cx="90" cy="52" r="14" fill={bar} fillOpacity="0.88" />
          <circle cx="90" cy="52" r="5" fill="#ffffff" />
        </g>
      );
    default:
      return (
        <g>
          <circle cx="90" cy="52" r="26" fill={bar} fillOpacity="0.85" />
          <path d="M64 52A26 26 0 0 0 116 52Z" fill="#ffffff" />
          <line x1="63" y1="52" x2="117" y2="52" stroke="#1b2a4a" strokeWidth="4" />
          <circle cx="90" cy="52" r="7.5" fill="#ffffff" stroke="#1b2a4a" strokeWidth="3.2" />
        </g>
      );
  }
}

function TrainerArtworkSvg({ uid, subtype }: { uid: string; subtype: string | undefined }) {
  const tMeta = getTrainerMeta(subtype);
  return (
    <svg viewBox="0 0 180 104" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`${uid}-tr`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={tMeta.bar} stopOpacity="0.26" />
          <stop offset="55%" stopColor="#ffffff" stopOpacity="0.92" />
          <stop offset="100%" stopColor={tMeta.bar} stopOpacity="0.38" />
        </linearGradient>
      </defs>
      <rect width="180" height="104" fill={`url(#${uid}-tr)`} />
      <circle cx="145" cy="20" r="34" fill={tMeta.bar} fillOpacity="0.14" />
      <circle cx="34" cy="86" r="28" fill={tMeta.bar} fillOpacity="0.12" />
      <TrainerEmblem subtype={subtype} bar={tMeta.bar} />
    </svg>
  );
}

function PokemonSilhouette({
  attribute,
  isRuleBox,
  variant,
  attrHex,
}: {
  attribute: number | undefined;
  isRuleBox: boolean;
  variant: number;
  attrHex: string;
}) {
  if (attribute === 2) {
    return (
      <g>
        <path
          d="M42 84C50 56 64 34 90 22C116 34 130 56 138 84C118 76 105 88 90 92C75 88 62 76 42 84Z"
          fill={isRuleBox ? "#ff7a45" : "#e04f33"}
          fillOpacity="0.92"
        />
        <path
          d="M66 78C72 56 80 42 90 32C100 42 108 56 114 78C104 72 97 80 90 83C83 80 76 72 66 78Z"
          fill="#ffd166"
        />
        <circle cx="81" cy="53" r="3" fill="#1b2a4a" />
        <circle cx="99" cy="53" r="3" fill="#1b2a4a" />
      </g>
    );
  }
  if (attribute === 5) {
    return (
      <g>
        <path
          d="M90 18C112 26 124 54 118 88C104 82 96 92 90 94C84 92 76 82 62 88C56 54 68 26 90 18Z"
          fill="#ffffff"
          fillOpacity="0.92"
        />
        <path d="M90 26L110 56L90 82L70 56Z" fill="#9456b8" fillOpacity="0.82" />
        <circle cx="90" cy="54" r="9" fill="#f9a8d4" />
      </g>
    );
  }
  if (attribute === 4) {
    return (
      <g>
        <polygon points="90,16 128,46 114,90 66,90 52,46" fill="#1b2a4a" fillOpacity="0.86" />
        <path d="M96 22L72 56H90L84 86L109 50H91L96 22Z" fill="#ffc93c" />
      </g>
    );
  }
  if (variant === 0 || variant === 2) {
    return (
      <g>
        <polygon points="90,18 128,46 112,86 68,86 52,46" fill="#2d8ad3" fillOpacity="0.86" />
        <polygon points="90,26 118,52 90,78 62,52" fill="#ff5a5f" fillOpacity="0.9" />
        <circle cx="90" cy="50" r="8" fill="#ffffff" />
        <circle cx="90" cy="50" r="3.5" fill="#1b2a4a" />
      </g>
    );
  }
  return (
    <g>
      <circle cx="90" cy="54" r="30" fill="#ffffff" fillOpacity="0.88" />
      <path
        d="M66 64C70 42 82 32 90 28C98 32 110 42 114 64C104 74 76 74 66 64Z"
        fill={attrHex}
        fillOpacity="0.88"
      />
      <circle cx="81" cy="52" r="3" fill="#ffffff" />
      <circle cx="99" cy="52" r="3" fill="#ffffff" />
    </g>
  );
}

function PokemonArtworkSvg({
  uid,
  card,
  attr,
}: {
  uid: string;
  card: CardPresentation;
  attr: AttributeMeta;
}) {
  const isRuleBox = card.ruleTags.length > 0;
  const variant = card.printId.startsWith("cn:")
    ? Number(BigInt(card.printId.slice(3)) % 5n)
    : Array.from(card.printId).reduce((sum, char) => (sum + char.charCodeAt(0)) % 5, 0);

  return (
    <svg viewBox="0 0 180 108" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`${uid}-pk`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={isRuleBox ? "#1b2a4a" : attr.lightHex} />
          <stop offset="52%" stopColor={attr.hex} stopOpacity={isRuleBox ? "0.9" : "0.62"} />
          <stop offset="100%" stopColor={isRuleBox ? "#121b33" : attr.lightHex} />
        </linearGradient>
        <radialGradient id={`${uid}-glow`} cx="50%" cy="46%" r="54%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity={isRuleBox ? "0.42" : "0.75"} />
          <stop offset="100%" stopColor={attr.hex} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="180" height="108" fill={`url(#${uid}-pk)`} />
      <circle cx="90" cy="52" r="56" fill={`url(#${uid}-glow)`} />
      {isRuleBox && (
        <g stroke="#ffc93c" strokeOpacity="0.45" strokeWidth="1.5">
          <line x1="12" y1="16" x2="54" y2="42" />
          <line x1="168" y1="16" x2="126" y2="42" />
          <line x1="18" y1="92" x2="58" y2="68" />
          <line x1="162" y1="92" x2="122" y2="68" />
        </g>
      )}
      <PokemonSilhouette
        attribute={card.attribute}
        isRuleBox={isRuleBox}
        variant={variant}
        attrHex={attr.hex}
      />
    </svg>
  );
}

export function CardArtworkSvg({ card }: { card: CardPresentation }) {
  const attr = getAttributeMeta(card.attribute);
  const uid = `art-${card.printId}`;

  if (card.category === "energy") {
    return <EnergyArtworkSvg uid={uid} attr={attr} />;
  }
  if (card.category === "trainer") {
    return <TrainerArtworkSvg uid={uid} subtype={card.subtype} />;
  }
  return <PokemonArtworkSvg uid={uid} card={card} attr={attr} />;
}
