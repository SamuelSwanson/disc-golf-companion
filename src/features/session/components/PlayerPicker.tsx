import { Button } from "../../../ui/components";
import type { SessionSnapshot } from "../lib/controller";
import s from "../session.module.css";

/** Style and throwing-hand choice (the coach also works these out itself from the throws). */
export function PlayerPicker({ snap, onPick }: { snap: SessionSnapshot; onPick: (style: SessionSnapshot["style"], hand: SessionSnapshot["handedness"]) => void }) {
  return (
    <>
      <div className={s.pickRow}>
        <span>Style</span>
        {(["backhand", "forehand"] as const).map((st) => (
          <Button key={st} size="small" aria-pressed={snap.style === st} onClick={() => onPick(st, snap.handedness)}>
            {st === "backhand" ? "Backhand" : "Forehand"}
          </Button>
        ))}
      </div>
      <div className={s.pickRow}>
        <span>Throwing hand</span>
        {(["right", "left"] as const).map((h) => (
          <Button key={h} size="small" aria-pressed={snap.handedness === h} onClick={() => onPick(snap.style, h)}>
            {h === "right" ? "Right" : "Left"}
          </Button>
        ))}
      </div>
    </>
  );
}
