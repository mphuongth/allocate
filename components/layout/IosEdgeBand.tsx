// Keeps iPadOS 26 from drawing its "glass" blur over the top of the Home Screen
// app (it smeared the page title). WebKit skips the glass when a fixed,
// full-width, >10px element with a plain background sits at the top edge, and
// fills the edge with that colour instead. This is that element; it paints
// nothing and is only shown in standalone mode — see .ios-edge-band in
// app/globals.css and components/layout/__tests__/IosEdgeBand.test.tsx.
export default function IosEdgeBand() {
  return <div className="ios-edge-band" aria-hidden="true" />
}
