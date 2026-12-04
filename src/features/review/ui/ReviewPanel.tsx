import type { Cue, LensSnapshot } from "../../../shared/document";
import { timecode } from "../../../shared/time";
import { nearestCue } from "../model/review";
import { downloadProgram } from "../lib/downloadProgram";
import { LensReviewReadout } from "../../lens/ui/LensReviewReadout";
export function ReviewPanel({
  cues,
  duration,
  time,
  review,
  seek,
  live,
  lens,
}: {
  cues: Cue[];
  duration: number;
  time: number;
  review: boolean;
  seek: (value: number) => void;
  live: () => void;
  lens?: LensSnapshot;
}) {
  return (
    <section className="review-panel">
      <h2>
        节目回看 <span>{review ? "历史节目" : "跟随直播"}</span>
      </h2>
      <LensReviewReadout lens={lens} />
      <input
        aria-label="节目回看时刻"
        type="range"
        min="0"
        max={Math.max(0.04, duration)}
        step=".04"
        value={time}
        onChange={(event) => seek(+event.target.value)}
      />
      <div className="actions">
        <span className="mono">
          {timecode(time)} / {timecode(duration)}
        </span>
        <button onClick={live}>返回直播</button>
        <button onClick={() => downloadProgram(cues, duration)}>下载节目记录</button>
      </div>
      <ol className="cue-list">
        {cues
          .slice(-8)
          .reverse()
          .map((cue, index) => (
            <li
              key={cues.length - index}
              className={nearestCue(cues, time) === cue ? "current-cue" : ""}
            >
              <button onClick={() => seek(cue.time)}>
                <span className="mono">{timecode(cue.time)}</span>
                {cue.action}
              </button>
            </li>
          ))}
      </ol>
    </section>
  );
}
