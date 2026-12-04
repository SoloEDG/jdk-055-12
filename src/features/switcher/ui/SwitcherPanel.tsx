import { timecode } from "../../../shared/time";
export function SwitcherPanel({
  time,
  running,
  toggle,
  take,
  canTake,
}: {
  time: number;
  running: boolean;
  toggle: () => void;
  take: () => void;
  canTake: boolean;
}) {
  return (
    <section className="switcher">
      <h2>
        导播切换 <span className="mono">{timecode(time)}</span>
      </h2>
      <div className="actions">
        <button onClick={toggle}>{running ? "暂停演出" : "开始演出"}</button>
        <button className="take-button" disabled={!canTake} onClick={take}>
          CUT · 切入直播
        </button>
      </div>
    </section>
  );
}
