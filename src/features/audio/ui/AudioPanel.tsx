import type { Mixer } from "../../../shared/document";
import { mixerLabels } from "../model/mixer";
import { levelsAt } from "../lib/levels";
export function AudioPanel({
  mixer,
  update,
  time,
  monitor,
  setMonitor,
}: {
  mixer: Mixer;
  update: (mixer: Mixer, label: string) => void;
  time: number;
  monitor: boolean;
  setMonitor: (value: boolean) => void;
}) {
  const levels = levelsAt(mixer, time);
  return (
    <section>
      <h2>
        音频控制 <span>合成演出监听</span>
      </h2>
      <div className="mixer">
        {(Object.keys(mixerLabels) as (keyof Mixer)[]).map((key) => (
          <label key={key}>
            {mixerLabels[key]}
            <output>{Math.round(mixer[key] * 100)}%</output>
            <input
              aria-label={mixerLabels[key] + "音量"}
              type="range"
              min="0"
              max="1"
              step=".01"
              value={mixer[key]}
              onChange={(event) =>
                update({ ...mixer, [key]: +event.target.value }, mixerLabels[key])
              }
            />
            {key !== "master" && (
              <meter
                aria-label={mixerLabels[key] + "电平"}
                min="0"
                max="1"
                value={levels.find((level) => level.key === key)!.value}
              />
            )}
          </label>
        ))}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={monitor}
          onChange={(event) => setMonitor(event.target.checked)}
        />
        开启声音监听
      </label>
    </section>
  );
}
