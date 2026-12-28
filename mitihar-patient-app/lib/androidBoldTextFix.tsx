import React, { useContext } from "react";
import * as RN from "react-native";

// With Android's "Bold text" setting on, Text without an explicit weight is
// drawn bolder than it was measured, so its last word is cut off. Giving it a
// default weight keeps both equal. Nested Text still inherits from its parent.
if (RN.Platform.OS === "android") {
  const BaseText = RN.Text;
  const base = { fontWeight: "400" } as const;

  function Text({ style, ...props }: RN.TextProps) {
    const nested = useContext((RN as any).unstable_TextAncestorContext);
    return <BaseText {...props} style={nested ? style : [base, style]} />;
  }

  Object.defineProperty(require("react-native"), "Text", { configurable: true, enumerable: true, get: () => Text });
}
