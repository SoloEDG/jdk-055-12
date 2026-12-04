export function performersAt(time: number) {
  return [
    { x: 640 + Math.sin(time * 0.32) * 110, y: 410, color: "#f2c1a4", label: "主唱" },
    { x: 320 + Math.sin(time * 0.21) * 38, y: 420, color: "#b8caf2", label: "吉他" },
    { x: 980 + Math.cos(time * 0.29) * 42, y: 408, color: "#ead18f", label: "贝斯" },
  ];
}
