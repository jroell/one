/** The One ring as a single path, for one-color renderers: SVG, a canvas and React Native. */
export const ONE_RING_PATH =
  "M17.15 80.8A37.66 26.28 -24 0 1 85.96 50.16A37.66 26.28 -24 0 1 17.15 80.8ZM24.56 76.21A29.03 16.48 -24 0 0 77.6 52.6A29.03 16.48 -24 0 0 24.56 76.21Z";

/** The box the ring fills. */
export const ONE_RING_BOX = { x: 15.53, y: 37, width: 72.06, height: 56.96 } as const;

export const ONE_RING_VIEW_BOX = `${ONE_RING_BOX.x} ${ONE_RING_BOX.y} ${ONE_RING_BOX.width} ${ONE_RING_BOX.height}`;
