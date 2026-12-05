import { useEffect, useRef, useState } from 'react';

const DESIGNS = [
  ['mustard', 'Mustard', '#c9a91c'], ['mauve', 'Mauve', '#9a6478'], ['beige', 'Beige', '#9b7a5c'], ['navy', 'Navy', '#27356e'],
  ['brown', 'Brown', '#7a4a2c'], ['red', 'Red', '#d01f1f'], ['teal', 'Teal', '#14618a'],
] as const;

/** The suit turns as the page scrolls, and each turn reveals the next colour. */
export function Showcase() {
  const track = useRef<HTMLElement>(null);
  const cards = useRef<(HTMLImageElement | null)[]>([]);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    const draw = () => {
      frame = 0;
      const box = track.current!.getBoundingClientRect();
      const done = Math.min(1, Math.max(0, -box.top / (box.height - innerHeight)));
      const raw = done * (DESIGNS.length - 1);
      // Rest on each design, then turn quickly to the next one.
      const t = Math.min(1, Math.max(0, (raw % 1 - 0.25) * 2));
      const at = Math.floor(raw) + t * t * (3 - 2 * t);
      cards.current.forEach((card, i) => {
        const d = i - at;
        const shown = Math.abs(d) < 0.5 || (d === -0.5);
        card!.style.visibility = shown ? 'visible' : 'hidden';
        card!.style.transform = still ? 'none' : `rotateY(${d * 180}deg) scale(${1 - Math.min(0.5, Math.abs(d)) * 0.16})`;
      });
      setActive(Math.round(at));
    };
    const queue = () => { frame ||= requestAnimationFrame(draw); };
    draw();
    addEventListener('scroll', queue, { passive: true });
    addEventListener('resize', queue);
    return () => { removeEventListener('scroll', queue); removeEventListener('resize', queue); cancelAnimationFrame(frame); };
  }, []);

  const [, name, colour] = DESIGNS[active];
  return (
    <section className="showcase" ref={track} style={{ height: `${DESIGNS.length * 75}vh` }} aria-label="Ramsha collection">
      <div className="showcase-stage" style={{ '--tone': colour } as React.CSSProperties}>
        <div className="showcase-text">
          <p className="eyebrow">KA collection</p>
          <h2>Ramsha</h2>
          <p className="showcase-name" aria-live="polite">{name} · {active + 1} / {DESIGNS.length}</p>
          <div className="swatches" aria-hidden>{DESIGNS.map(([key, , c], i) => <span key={key} className={i === active ? 'on' : ''} style={{ background: c }} />)}</div>
          <p className="muted">Scroll to turn the suit and see the next colour.</p>
        </div>
        <div className="turntable">{DESIGNS.map(([key, label], i) => (
          <img key={key} ref={(el) => { cards.current[i] = el; }} src={`/designs/${key}.webp`} alt={`Model wearing the Ramsha suit in ${label}`} width={561} height={681} />
        ))}</div>
      </div>
    </section>
  );
}
