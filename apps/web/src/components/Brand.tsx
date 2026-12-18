export function Emblem() {
  return (
    <svg viewBox="0 0 32 32">
      <circle cx="16" cy="16" r="13" fill="#fff" stroke="#1b2a4a" strokeWidth="2.2" />
      <path d="M3 16a13 13 0 0 1 26 0Z" fill="#ff5a5f" stroke="#1b2a4a" strokeWidth="2.2" />
      <line x1="3" y1="16" x2="29" y2="16" stroke="#1b2a4a" strokeWidth="2.4" />
      <circle cx="16" cy="16" r="4.2" fill="#fff" stroke="#1b2a4a" strokeWidth="2.2" />
      <circle cx="16" cy="16" r="1.7" fill="#ffc93c" />
    </svg>
  );
}
export function MobileStatus({ light = false }) {
  return (
    <div aria-hidden="true" className={light ? "m-status light" : "m-status"}>
      <b>9:41</b>
      <i className="island" />
      <span className="m-stat-r">
        <svg viewBox="0 0 18 12" fill="currentColor">
          <rect x="1" y="7" width="3" height="5" rx="1" />
          <rect x="6" y="5" width="3" height="7" rx="1" />
          <rect x="11" y="2.5" width="3" height="9.5" rx="1" />
          <rect x="15.5" y="0.5" width="2.5" height="11.5" rx="1" />
        </svg>
        <svg viewBox="0 0 24 12">
          <rect
            x="1"
            y="1.5"
            width="19"
            height="9"
            rx="2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <rect x="3" y="3.5" width="14" height="5" rx="1" fill="currentColor" />
          <rect x="21.5" y="4" width="2" height="4" rx=".8" fill="currentColor" />
        </svg>
      </span>
    </div>
  );
}
