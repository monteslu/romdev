export function nextSteps(pairs, strict) {
  const tips = new Set();
  for (const { check } of pairs) {
    for (const reason of check.reasons) {
      const tip = /cropped|framing/.test(reason)
        ? "Restore vertical scale and FOV. Check horizontal FOV units and the X coefficient."
        : /HUD/.test(reason)
          ? "Check HUD coordinates and probe rectangles. Adjust hudX about its center and hudWidth independently."
          : /Edge|edges|detail/.test(reason)
            ? "Check known objects on both sides through a turn. Inspect horizontal culling limits and side padding."
            : /landmarks/.test(reason)
              ? "Check frame alignment and input timing. Choose a detailed scene with visible top and bottom landmarks."
              : /16:9/.test(reason)
                ? "Check the display aspect. Use anamorphic only if projection already renders a wide scene."
                : reason;
      tips.add(tip);
    }
  }
  if (!strict)
    tips.add("Supply strict HUD and edge probes before accepting this patch.");
  return {
    firstFailure: pairs.find((p) => !p.check.verified)?.after.frame,
    nextSteps: [...tips],
  };
}
