import { Card, Notice } from "../../ui/components";
import type { SettingsRecord } from "../../data/types";
import { useThemePref } from "../../ui/theme";
import { RadioGroup } from "./RadioGroup";
import s from "./SettingsPage.module.css";

type Patch = Partial<Omit<SettingsRecord, "id">>;

/** Light / dark. Saved in this browser right away (not in the database or the backup). */
export function AppearanceSection() {
  const [theme, setTheme] = useThemePref();
  return (
    <Card className={s.section}>
      <h2 id="appearance">Appearance</h2>
      <RadioGroup
        legend="Theme"
        value={theme}
        onChange={setTheme}
        options={[
          { value: "system", label: "System", hint: "Match this phone or computer" },
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
        ]}
      />
    </Card>
  );
}

export function DefaultsSection({ settings, onChange }: { settings: SettingsRecord; onChange: (p: Patch) => void }) {
  return (
    <Card className={s.section}>
      <h2 id="defaults">Defaults</h2>
      <p className={s.lead}>Used to pre-fill new analyses. You can still change them for each throw.</p>
      <div className={s.fieldGrid}>
        <RadioGroup
          legend="Throwing hand"
          value={settings.defaultHandedness}
          onChange={(v) => onChange({ defaultHandedness: v })}
          options={[
            { value: "right", label: "Right-handed" },
            { value: "left", label: "Left-handed" },
          ]}
        />
        <RadioGroup
          legend="Throwing style"
          value={settings.defaultStyle}
          onChange={(v) => onChange({ defaultStyle: v })}
          options={[
            { value: "backhand", label: "Backhand" },
            { value: "forehand", label: "Forehand" },
          ]}
        />
        <RadioGroup
          legend="Speed units"
          value={settings.units}
          onChange={(v) => onChange({ units: v })}
          options={[
            { value: "mph", label: "mph" },
            { value: "kmh", label: "km/h" },
          ]}
        />
      </div>
    </Card>
  );
}

export function PoseModelSection({ settings, onChange }: { settings: SettingsRecord; onChange: (p: Patch) => void }) {
  const consent = settings.heavyModelConsent;
  return (
    <Card className={s.section}>
      <h2 id="pose-model">Pose model</h2>
      <p className={s.lead}>
        The pose model is the part that finds your joints (shoulders, elbows, hips, knees, feet) in each video frame.
        It always runs on this device. <strong>Your video never leaves this device</strong>, whichever model you choose.
      </p>
      <RadioGroup
        legend="Which model to use"
        stacked
        value={settings.poseModel}
        onChange={(v) => onChange({ poseModel: v })}
        options={[
          {
            value: "full",
            label: <strong>Full (recommended)</strong>,
            hint: "About 9 MB, included with this app. Nothing is downloaded from anyone else.",
          },
          {
            value: "heavy",
            label: <strong>Heavy (more accurate, slower)</strong>,
            hint: consent
              ? "About 29 MB, downloaded from Google's model server the first time it is used."
              : "Tick the box below first to allow the download.",
            disabled: !consent,
          },
        ]}
      />
      <Notice tone="info">
        <p style={{ marginBottom: "var(--space-2)" }}>
          <strong>About the heavy model.</strong> It is too large to include with this app, so it is downloaded directly
          from Google (storage.googleapis.com). Like visiting any website, Google receives that download request,
          which includes your IP address and browser type. No video, images or results are sent.
        </p>
        <label className={s.checkbox}>
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) =>
              onChange(e.target.checked ? { heavyModelConsent: true } : { heavyModelConsent: false, poseModel: "full" })
            }
          />
          <span>I understand, and allow the app to download the heavy model (~29 MB) from Google&apos;s model server.</span>
        </label>
      </Notice>
    </Card>
  );
}
