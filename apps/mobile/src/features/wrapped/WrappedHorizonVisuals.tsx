import { WRAPPED_START as START } from "@t3tools/client-runtime/state/wrapped";
import { ONE_RING_BOX, ONE_RING_PATH, ONE_RING_VIEW_BOX } from "@t3tools/shared/oneRing";
import { View } from "react-native";
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from "react-native-svg";

/** The One ring on its own reflection. */
export function RingReflection({ width }: { readonly width: number }) {
  const mark = Math.min(230, Math.round(width * 0.56));
  const height = Math.round((mark * ONE_RING_BOX.height) / ONE_RING_BOX.width);
  const depth = Math.round(height * 0.86);
  return (
    <View>
      <View style={{ paddingHorizontal: 24 }}>
        <Svg width={mark} height={height} viewBox={ONE_RING_VIEW_BOX}>
          <Path d={ONE_RING_PATH} fill={START.accent} />
        </Svg>
      </View>
      <View
        style={{
          borderTopWidth: 3,
          borderTopColor: START.accent,
          experimental_backgroundImage: `linear-gradient(${START.water}, ${START.bg} 85%)`,
          paddingHorizontal: 24,
          height: depth,
          overflow: "hidden",
        }}
      >
        <Svg width={mark} height={height} viewBox={ONE_RING_VIEW_BOX}>
          <Defs>
            <LinearGradient id="depth" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#fff" stopOpacity="0.42" />
              <Stop offset="0.72" stopColor="#fff" stopOpacity="0" />
            </LinearGradient>
            <Mask id="fade">
              <Rect x="0" y="37" width="130" height="57" fill="url(#depth)" />
            </Mask>
          </Defs>
          <G mask="url(#fade)">
            <Path
              d={ONE_RING_PATH}
              fill={START.accent}
              transform="translate(0, 130.96) scale(1, -1)"
            />
          </G>
        </Svg>
      </View>
    </View>
  );
}
