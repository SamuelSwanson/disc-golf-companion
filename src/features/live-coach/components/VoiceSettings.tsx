import type { ModelPref } from "../lib/prefs";
import type { VoicePrefs } from "../lib/voice";
import s from "../live.module.css";

export function VoiceSettings({
  voice,
  model,
  speechSupported,
  onVoice,
  onModel,
}: {
  voice: VoicePrefs;
  model: ModelPref;
  speechSupported: boolean;
  onVoice: (p: Partial<VoicePrefs>) => void;
  onModel: (m: ModelPref) => void;
}) {
  return (
    <div className={s.prefs}>
      <label className={s.check}>
        <input type="checkbox" checked={!voice.muted} onChange={(e) => onVoice({ muted: !e.target.checked })} />
        Coach voice on
      </label>
      <label className={s.field}>
        Volume
        <input type="range" min={0} max={1} step={0.1} value={voice.volume} disabled={!speechSupported} onChange={(e) => onVoice({ volume: Number(e.target.value) })} />
      </label>
      <label className={s.field}>
        Speaking speed
        <input type="range" min={0.7} max={1.4} step={0.1} value={voice.rate} disabled={!speechSupported} onChange={(e) => onVoice({ rate: Number(e.target.value) })} />
      </label>
      <label className={s.check}>
        <input type="checkbox" checked={voice.beep} onChange={(e) => onVoice({ beep: e.target.checked })} />
        Beep with cues
      </label>
      <label className={s.check}>
        <input type="checkbox" checked={voice.flash} onChange={(e) => onVoice({ flash: e.target.checked })} />
        Flash the screen with cues
      </label>
      <label className={s.field}>
        Pose model
        <select value={model} onChange={(e) => onModel(e.target.value as ModelPref)}>
          <option value="auto">Automatic (steps down if slow)</option>
          <option value="lite">Fast (lite)</option>
          <option value="full">Accurate (full)</option>
        </select>
      </label>
    </div>
  );
}
