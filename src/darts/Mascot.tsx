/** "Flight", the show's original mascot: a cheerful dart in a bow tie. */
export function Mascot({ size = 90, cheer = false }: { size?: number; cheer?: boolean }) {
  return (
    <svg viewBox="0 0 120 160" width={size} height={size * 1.33} className={`mascot ${cheer ? 'cheer' : ''}`} aria-hidden>
      {/* flights */}
      <path d="M60 8 L92 40 L60 46 L28 40 Z" fill="#e8322b" stroke="#7a0d0a" strokeWidth={3} strokeLinejoin="round" />
      <path d="M60 8 L60 46" stroke="#7a0d0a" strokeWidth={2} />
      {/* barrel body */}
      <rect x={36} y={44} width={48} height={78} rx={22} fill="#f2c14e" stroke="#8a5a00" strokeWidth={3} />
      {[64, 74, 84, 94, 104].map((y) => <line key={y} x1={40} x2={80} y1={y} y2={y} stroke="#c9952a" strokeWidth={2} opacity={0.6} />)}
      {/* face */}
      <circle cx={50} cy={70} r={8} fill="#fff" stroke="#3a2a00" strokeWidth={2} /><circle cx={70} cy={70} r={8} fill="#fff" stroke="#3a2a00" strokeWidth={2} />
      <circle cx={51} cy={71} r={3.5} fill="#1b1b1b" /><circle cx={71} cy={71} r={3.5} fill="#1b1b1b" />
      <path d="M48 86 Q60 98 72 86" fill="#7a0d0a" stroke="#3a2a00" strokeWidth={2} />
      {/* bow tie */}
      <path d="M60 104 L46 97 L46 111 Z M60 104 L74 97 L74 111 Z" fill="#1f4fbf" stroke="#0b1f55" strokeWidth={2} strokeLinejoin="round" /><circle cx={60} cy={104} r={3.5} fill="#0b1f55" />
      {/* arms */}
      <path d={cheer ? 'M38 80 L16 52' : 'M38 84 L20 100'} stroke="#8a5a00" strokeWidth={5} strokeLinecap="round" />
      <path d={cheer ? 'M82 80 L104 52' : 'M82 84 L100 100'} stroke="#8a5a00" strokeWidth={5} strokeLinecap="round" />
      {/* point */}
      <path d="M54 122 L60 156 L66 122 Z" fill="#c7ccd6" stroke="#5b6170" strokeWidth={2} strokeLinejoin="round" />
    </svg>
  );
}
