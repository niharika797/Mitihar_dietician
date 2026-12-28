import React from "react";
import Svg, { Path } from "react-native-svg";
import { LOGO_BOWL, LOGO_GREEN, LOGO_LEAF, LOGO_M, LOGO_TEAL } from "./logoPaths";

/** The logo's mark without its letters. `size` is its width. */
export function Logo({ size = 96 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="260 20 345 345">
      <Path d={LOGO_M} fill={LOGO_TEAL} fillRule="evenodd" />
      <Path d={LOGO_BOWL} fill={LOGO_TEAL} fillRule="evenodd" />
      <Path d={LOGO_LEAF} fill={LOGO_GREEN} fillRule="evenodd" />
    </Svg>
  );
}
