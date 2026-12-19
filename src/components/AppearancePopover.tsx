import React, { useEffect, useRef } from 'react';
import { Check, Moon, RotateCcw, Sun } from 'lucide-react';
import {
  ACCENT_PRESETS,
  AppearanceSettings,
  DEFAULT_APPEARANCE,
  DensityPreset,
  FontFamilyPreset,
  FontSizePreset,
  GRAY_TONE_PRESETS,
} from '../lib/appearance';

interface AppearancePopoverProps {
  open: boolean;
  onClose: () => void;
  settings: AppearanceSettings;
  onChange: (next: AppearanceSettings) => void;
}

export const AppearancePopover: React.FC<AppearancePopoverProps> = ({
  open,
  onClose,
  settings,
  onChange,
}) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const update = <K extends keyof AppearanceSettings>(key: K, value: AppearanceSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  const segmentedClass = (active: boolean) =>
    `flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
      active
        ? 'bg-indigo-600 text-white shadow-sm'
        : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
    }`;

  return (
    <div
      ref={ref}
      className="fixed right-4 top-[56px] z-50 w-72 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Appearance
        </h3>
        <button
          type="button"
          onClick={() => onChange(DEFAULT_APPEARANCE)}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <RotateCcw className="h-3 w-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Mode */}
      <div className="space-y-1.5">
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Mode</span>
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => update('theme', 'light')}
            className={`${segmentedClass(settings.theme === 'light')} flex items-center justify-center gap-1.5`}
          >
            <Sun className="h-3.5 w-3.5" />
            <span>Light</span>
          </button>
          <button
            type="button"
            onClick={() => update('theme', 'dark')}
            className={`${segmentedClass(settings.theme === 'dark')} flex items-center justify-center gap-1.5`}
          >
            <Moon className="h-3.5 w-3.5" />
            <span>Dark</span>
          </button>
        </div>
      </div>

      {/* Dark Mode Gray Tone */}
      {settings.theme === 'dark' && (
        <div className="mt-3.5 space-y-1.5">
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
            Dark Gray Tone
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {GRAY_TONE_PRESETS.map((tone) => {
              const active = settings.grayTone === tone.id;
              return (
                <button
                  key={tone.id}
                  type="button"
                  onClick={() => update('grayTone', tone.id)}
                  className={`flex flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-[10px] font-medium transition ${
                    active
                      ? 'border-indigo-500 bg-indigo-500/10 text-indigo-300'
                      : 'border-slate-700/80 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                  }`}
                >
                  <span
                    style={{ backgroundColor: tone.swatch }}
                    className="h-4 w-full rounded-md border border-white/15"
                  />
                  <span>{tone.label}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-2">
            <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
              <span>Darkness</span>
              <span className="font-mono text-slate-300">
                {settings.darkLightness === 0
                  ? 'Default'
                  : settings.darkLightness > 0
                  ? `+${settings.darkLightness}`
                  : settings.darkLightness}
              </span>
            </div>
            <input
              type="range"
              min={-20}
              max={50}
              step={1}
              value={settings.darkLightness}
              onChange={(e) => update('darkLightness', Number(e.target.value))}
              aria-label="Dark mode lightness"
              className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-700 accent-indigo-500"
            />
            <div className="mt-0.5 flex justify-between text-[9px] text-slate-500">
              <span>Darker</span>
              <button
                type="button"
                onClick={() => update('darkLightness', 0)}
                className="hover:text-slate-300"
              >
                Reset
              </button>
              <span>Lighter</span>
            </div>
          </div>
        </div>
      )}

      {/* Accent Color */}
      <div className="mt-3.5 space-y-1.5">
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          Accent Color
        </span>
        <div className="grid grid-cols-6 gap-2">
          {ACCENT_PRESETS.map((preset) => {
            const active = settings.accent === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => update('accent', preset.id)}
                title={preset.label}
                aria-label={`${preset.label} theme`}
                style={{ backgroundColor: preset.swatch }}
                className={`flex h-8 w-8 items-center justify-center rounded-full text-white transition hover:scale-105 ${
                  active ? 'ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900' : ''
                }`}
              >
                {active && <Check className="h-4 w-4 stroke-[2.5]" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Font Size */}
      <div className="mt-3.5 space-y-1.5">
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          Font Size
        </span>
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
          {(
            [
              { id: 'sm', label: 'Small' },
              { id: 'md', label: 'Medium' },
              { id: 'lg', label: 'Large' },
            ] as Array<{ id: FontSizePreset; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update('fontSize', opt.id)}
              className={segmentedClass(settings.fontSize === opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Card Density */}
      <div className="mt-3.5 space-y-1.5">
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          Card Density
        </span>
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
          {(
            [
              { id: 'compact', label: 'Compact' },
              { id: 'comfortable', label: 'Comfortable' },
            ] as Array<{ id: DensityPreset; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update('density', opt.id)}
              className={segmentedClass(settings.density === opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Font Family */}
      <div className="mt-3.5 space-y-1.5">
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          Font Style
        </span>
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
          {(
            [
              { id: 'sans', label: 'Sans' },
              { id: 'mono', label: 'Mono' },
            ] as Array<{ id: FontFamilyPreset; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => update('fontFamily', opt.id)}
              className={segmentedClass(settings.fontFamily === opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
