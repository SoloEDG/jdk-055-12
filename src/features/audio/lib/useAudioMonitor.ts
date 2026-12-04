import { useEffect, useRef } from "react";
import type { Mixer } from "../../../shared/document";
export function useAudioMonitor(mixer: Mixer, time: number, enabled: boolean) {
  const engine = useRef<{
    context: AudioContext;
    gains: GainNode[];
    oscillators: OscillatorNode[];
  } | null>(null);
  useEffect(() => {
    if (!enabled) {
      const current = engine.current;
      engine.current = null;
      void current?.context.close();
      return;
    }
    const context = new AudioContext();
    const gains = [0, 1, 2].map(() => context.createGain());
    const oscillators = [110, 220, 329.63].map((frequency, index) => {
      const oscillator = context.createOscillator();
      oscillator.frequency.value = frequency;
      oscillator.type = index === 1 ? "sine" : "triangle";
      oscillator.connect(gains[index]).connect(context.destination);
      gains[index].gain.value = 0;
      oscillator.start();
      return oscillator;
    });
    engine.current = { context, gains, oscillators };
    void context.resume();
    return () => {
      engine.current = null;
      void context.close();
    };
  }, [enabled]);
  useEffect(() => {
    const current = engine.current;
    if (!current) return;
    const pulse = 0.55 + Math.sin(time * 3.2) * 0.2;
    [mixer.music, mixer.voice, mixer.ambience].forEach((gain, index) => {
      current.gains[index].gain.setTargetAtTime(
        gain * mixer.master * 0.06 * pulse,
        current.context.currentTime,
        0.025,
      );
    });
  }, [mixer, time, enabled]);
}
