/** GlowLeaf mark: a two-tone leaf with veins and a short stem. Decorative; the wordmark carries the name. */
export function GlowLeafLogo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-hidden="true" focusable="false" style={{ display: "block" }}>
      <path d="M12 52 C8 30 22 12 52 10 Z" fill="#66c974" />
      <path d="M52 10 C54 38 38 54 12 52 Z" fill="#2f9e44" />
      <path d="M12 52 L50 12" stroke="#1d6b2e" strokeWidth="2.4" strokeLinecap="round" fill="none" />
      <path
        d="M22 41 L30 43 M28 34 L37 37 M35 27 L43 31 M21 39 L22 31 M27 32 L29 24 M34 25 L36 18"
        stroke="#1d6b2e"
        strokeWidth="1.8"
        strokeLinecap="round"
        fill="none"
        opacity="0.75"
      />
      <path d="M12 52 L5 60" stroke="#1d6b2e" strokeWidth="3.2" strokeLinecap="round" fill="none" />
    </svg>
  );
}
