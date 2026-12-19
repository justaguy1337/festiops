/** The FestiOps wordmark glyph: a wire from an ember (change) node to a forest (current) node. */
export default function Mark() {
  return <svg viewBox="0 0 28 28" className="size-7" aria-hidden="true">
    <path d="M4 7h9v14h11" fill="none" className="stroke-ivory" strokeWidth="2" />
    <rect x="1" y="4" width="6" height="6" className="fill-ember" />
    <rect x="21" y="18" width="6" height="6" className="fill-forest" />
  </svg>;
}
