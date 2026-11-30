/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  ChevronDown,
  ChevronUp,
  Hand,
  MessageCircle,
  Minus,
  Plus,
  Shuffle,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  VOICELINE_INTERVAL_OPTIONS,
  type VoicelineIntervalId,
} from './audio/junoSpatialVoicelines';
import {
  CAMERA_PRESETS,
  LIGHTING_PRESETS,
  type CameraPresetId,
  type LightingPresetId,
} from './data/voicelines';
import {
  AquariumSceneController,
  MAX_JUNOS,
  MIN_JUNOS,
  type ActiveJunoModelId,
  type ActiveSpeechBubble,
} from './scene/AquariumScene';
import {
  BUILTIN_JUNO_MODELS,
  DEFAULT_BUILTIN_MODEL_ID,
  type BuiltinJunoModelOption,
} from './scene/externalJunoModel';

const LIGHTING_ORDER: LightingPresetId[] = ['daylight', 'reef', 'martian'];

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const bubbleRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const controllerRef = useRef<AquariumSceneController | null>(null);

  const [speeches, setSpeeches] = useState<ActiveSpeechBubble[]>([]);
  const [junoCount, setJunoCount] = useState(1);
  const [intervalId, setIntervalId] = useState<VoicelineIntervalId>('default');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('front');
  const [lightingPreset, setLightingPreset] = useState<LightingPresetId>('daylight');
  const [dockOpen, setDockOpen] = useState(true);
  const [contextLost, setContextLost] = useState(false);

  const [loadedModelName, setLoadedModelName] = useState<string | null>('Uravity');
  const [activeModelId, setActiveModelId] = useState<ActiveJunoModelId>(DEFAULT_BUILTIN_MODEL_ID);
  const [isLoadingModel, setIsLoadingModel] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);

  // Mount Three.js WebGL scene once inside dedicated isolated container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const controller = new AquariumSceneController(mount, {
      onSpeechesChange: (nextSpeeches) => {
        setSpeeches(nextSpeeches);
      },
      onBubblePositions: (coordMap) => {
        coordMap.forEach((coords, junoId) => {
          const el = bubbleRefs.current.get(junoId);
          if (!el) return;
          el.style.transform = `translate3d(${coords.x.toFixed(1)}px, ${coords.y.toFixed(1)}px, 0)`;
          el.style.visibility = coords.visible ? 'visible' : 'hidden';
        });
      },
      onJunoCountChange: (count) => {
        setJunoCount(count);
      },
      onModelChange: (modelName, modelId) => {
        setLoadedModelName(modelName);
        setActiveModelId(modelId);
      },
      onContextLostChange: (lost) => {
        setContextLost(lost);
      },
    });

    controllerRef.current = controller;

    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  // Keyboard shortcuts: 'H' toggles HUD drawer, 'Space' taps glass
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (event.key === 'h' || event.key === 'H') {
        setDockOpen((prev) => !prev);
      } else if (event.code === 'Space') {
        event.preventDefault();
        controllerRef.current?.triggerFrontGlassTap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSelectBuiltinModel = useCallback(async (modelId: BuiltinJunoModelOption['id']) => {
    const controller = controllerRef.current;
    if (!controller) return;
    setModelError(null);
    setIsLoadingModel(true);
    try {
      await controller.loadBuiltinJunoModel(modelId);
    } catch (err) {
      setModelError(
        err instanceof Error ? err.message : 'Could not load that Juno model.',
      );
    } finally {
      setIsLoadingModel(false);
    }
  }, []);

  const handleMixOutfits = useCallback(async () => {
    const controller = controllerRef.current;
    if (!controller) return;
    setModelError(null);
    setIsLoadingModel(true);
    try {
      await controller.mixJunoOutfits();
    } catch (err) {
      setModelError(
        err instanceof Error ? err.message : 'Could not mix Juno outfits.',
      );
    } finally {
      setIsLoadingModel(false);
    }
  }, []);

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      controllerRef.current?.setMuted(!next);
      return next;
    });
  }, []);

  const handleTapGlass = useCallback(() => {
    controllerRef.current?.triggerFrontGlassTap();
  }, []);

  const handleSayVoiceline = useCallback(() => {
    controllerRef.current?.triggerRandomVoiceline();
  }, []);

  const handleFeed = useCallback(() => {
    controllerRef.current?.dropSnacks();
  }, []);

  const handleAddJuno = useCallback(() => {
    controllerRef.current?.addJuno();
  }, []);

  const handleRemoveJuno = useCallback(() => {
    controllerRef.current?.removeJuno();
  }, []);

  const handleIntervalChange = useCallback((nextId: VoicelineIntervalId) => {
    setIntervalId(nextId);
    controllerRef.current?.setVoicelineInterval(nextId);
  }, []);

  const handleCameraPreset = useCallback((id: CameraPresetId) => {
    setCameraPreset(id);
    controllerRef.current?.setCameraPreset(id);
  }, []);

  const handleLightingPreset = useCallback((id: LightingPresetId) => {
    setLightingPreset(id);
    controllerRef.current?.applyLightingPreset(id);
  }, []);

  const setBubbleEl = useCallback((junoId: number, el: HTMLDivElement | null) => {
    if (el) {
      bubbleRefs.current.set(junoId, el);
    } else {
      bubbleRefs.current.delete(junoId);
    }
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#071019] text-[#eef5fb]">
      {/* Isolated WebGL canvas mount */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="Interactive 3D aquarium containing Juno from Overwatch. Click or tap the glass to startle her."
      />

      {/* Graceful WebGL fallback overlay if context is lost */}
      {contextLost && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#071019]/95 p-6">
          <div className="max-w-sm rounded-xl border border-[#24394d] bg-[#0e1b28] p-6 text-center">
            <h2 className="font-display text-lg font-semibold text-white">
              Display Paused
            </h2>
            <p className="mt-2 text-sm text-[#9cb4c9]">
              The 3D graphics context was interrupted. Reload the page to restore Juno&apos;s aquarium.
            </p>
          </div>
        </div>
      )}

      {/* Minimal Top-Left Title (unboxed metadata, zero pills, zero pulsing dots) */}
      <header className="pointer-events-none fixed left-5 top-5 z-10 select-none">
        <h1 className="font-display text-xl font-semibold tracking-tight text-white">
          Juno Aquarium
        </h1>
        <p className="mt-0.5 text-xs text-[#93afc5]">
          Tap glass to startle <span aria-hidden="true">·</span> Click Juno or props{' '}
          <span aria-hidden="true">·</span> Drag to orbit
          {loadedModelName ? (
            <>
              {' '}
              <span aria-hidden="true">·</span>{' '}
              <span className="text-[#78e4f5]">{loadedModelName}</span>
            </>
          ) : null}
        </p>
        {modelError && (
          <p className="mt-1 text-xs text-[#ff9370]" role="alert">
            {modelError}
          </p>
        )}
      </header>

      {/* 3D-Anchored Speech Bubbles above active speaking Juno(s) */}
      <div aria-live="polite">
        {speeches.map((speech) => (
          <div
            key={speech.junoId}
            ref={(el) => setBubbleEl(speech.junoId, el)}
            className="pointer-events-none fixed left-0 top-0 z-20 will-change-transform"
            style={{ visibility: 'hidden' }}
          >
            <div
              key={speech.seq}
              className={`relative max-w-[270px] rounded-2xl border px-4 py-2.5 shadow-lg ${
                speech.scared
                  ? 'speech-bubble-scared border-[#ff7e52] bg-[#21131a]/95 text-[#fff4ef]'
                  : speech.speakerName === 'Winton'
                    ? 'speech-bubble-calm border-[#e8b35a]/75 bg-[#1a1610]/94 text-[#fff8eb]'
                    : 'speech-bubble-calm border-[#47c8e0]/60 bg-[#0b1824]/92 text-[#eef8ff]'
              }`}
            >
              <div className="flex items-baseline justify-between gap-3">
                <span
                  className={`text-[11px] font-semibold tracking-wide ${
                    speech.scared
                      ? 'text-[#ff9470]'
                      : speech.speakerName === 'Winton'
                        ? 'text-[#f5c76c]'
                        : 'text-[#6ce2f5]'
                  }`}
                >
                  {speech.speakerName
                    ? speech.speakerName
                    : junoCount > 1
                      ? speech.outfitLabel
                        ? `Juno #${speech.junoId} · ${speech.outfitLabel}`
                        : `Juno #${speech.junoId}`
                      : 'Juno'}
                </span>
                {speech.scared && (
                  <span className="text-[11px] font-medium text-[#ffb499]">
                    Startled
                  </span>
                )}
              </div>
              <p
                className={`mt-0.5 leading-snug ${
                  speech.scared
                    ? 'font-display text-lg font-semibold tracking-tight text-white'
                    : 'text-[14px] font-medium text-[#e9f5ff]'
                }`}
              >
                &ldquo;{speech.text}&rdquo;
              </p>
              <div
                className={`absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-b border-r ${
                  speech.scared
                    ? 'border-[#ff7e52] bg-[#21131a]'
                    : 'border-[#47c8e0]/60 bg-[#0b1824]'
                }`}
              />
            </div>
          </div>
        ))}
      </div>

      {/* Collapsible Unified Bottom Control Dock (zero viewport occlusion, zero backdrop-filter) */}
      <div
        className={`fixed bottom-5 left-1/2 z-20 w-auto max-w-[96vw] -translate-x-1/2 transition-transform duration-200 ease-out ${
          dockOpen ? 'translate-y-0' : 'translate-y-[calc(100%+20px)]'
        }`}
      >
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setDockOpen((prev) => !prev)}
            className={`mb-1.5 inline-flex items-center gap-1.5 rounded-t-lg rounded-b-md border border-[#23394d] bg-[#0b1622]/95 px-3 py-1 text-xs font-medium text-[#b8cfe2] transition-colors hover:border-[#395b78] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4fd8ef] whitespace-nowrap shrink-0 ${
              dockOpen ? '' : '-translate-y-7'
            }`}
            aria-expanded={dockOpen}
            aria-label={dockOpen ? 'Hide controls' : 'Show controls'}
          >
            {dockOpen ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Hide Controls</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Show Controls</span>
              </>
            )}
          </button>
        </div>

        {/* Main horizontal dock bar */}
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-[#22374a] bg-[#0b1622]/95 px-3.5 py-2.5 shadow-2xl">
          {/* Primary Actions */}
          <button
            type="button"
            onClick={handleTapGlass}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#e65e33] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#f26e44] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff8c66] whitespace-nowrap shrink-0"
          >
            <Hand className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tap Glass</span>
          </button>

          <button
            type="button"
            onClick={handleFeed}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#263f54] bg-[#122232] px-3 text-xs font-medium text-[#d8ebf8] transition-colors hover:border-[#3e6482] hover:bg-[#192f44] hover:text-white active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4fd8ef] whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#f5c76c]" aria-hidden="true" />
            <span>Feed</span>
          </button>

          <button
            type="button"
            onClick={handleSayVoiceline}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#263f54] bg-[#122232] px-3 text-xs font-medium text-[#d8ebf8] transition-colors hover:border-[#3e6482] hover:bg-[#192f44] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4fd8ef] whitespace-nowrap shrink-0"
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Voiceline</span>
          </button>

          <button
            type="button"
            onClick={handleToggleSound}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#263f54] bg-[#122232] px-3 text-xs font-medium text-[#d8ebf8] transition-colors hover:border-[#3e6482] hover:bg-[#192f44] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4fd8ef] whitespace-nowrap shrink-0"
            aria-pressed={soundEnabled}
          >
            {soundEnabled ? (
              <>
                <Volume2 className="h-3.5 w-3.5 text-[#58ddf2]" aria-hidden="true" />
                <span>Audio On</span>
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5 text-[#7f97ab]" aria-hidden="true" />
                <span>Muted</span>
              </>
            )}
          </button>

          {/* Juno Model Skin Selector */}
          <div
            className="flex items-center gap-1 rounded-lg bg-[#08101a] p-1"
            role="group"
            aria-label="Juno 3D model"
          >
            <span className="px-1.5 text-[11px] font-medium text-[#7b97ae] whitespace-nowrap shrink-0">
              Model
            </span>
            {BUILTIN_JUNO_MODELS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isLoadingModel}
                onClick={() => handleSelectBuiltinModel(opt.id)}
                title={
                  junoCount > 1
                    ? `Switch newest Juno to ${opt.label}`
                    : `Switch Juno to ${opt.label}`
                }
                className={`h-7 rounded-md px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4fd8ef] ${
                  activeModelId === opt.id
                    ? 'bg-[#1c354c] text-white'
                    : 'text-[#8ea9bf] hover:text-[#dcebf7]'
                }`}
              >
                {opt.label}
              </button>
            ))}
            {junoCount > 1 && (
              <button
                type="button"
                disabled={isLoadingModel}
                onClick={handleMixOutfits}
                title="Give every Juno in the tank a different outfit"
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-[#7be4f5] transition-colors hover:bg-[#16293b] hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4fd8ef]"
              >
                <Shuffle className="h-3 w-3" aria-hidden="true" />
                <span>Mix</span>
              </button>
            )}
          </div>

          <div className="hidden h-5 w-px bg-[#1f3447] sm:block" aria-hidden="true" />

          {/* Juno Population Stepper */}
          <div
            className="flex h-9 items-center gap-1 rounded-lg border border-[#233a4e] bg-[#08101a] px-1"
            role="group"
            aria-label="Number of Junos in tank"
          >
            <button
              type="button"
              onClick={handleRemoveJuno}
              disabled={junoCount <= MIN_JUNOS}
              aria-label="Remove Juno"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#b8cfe2] transition-colors hover:bg-[#16293b] hover:text-white disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4fd8ef]"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="min-w-[66px] text-center text-xs font-medium tabular-nums text-[#e6f2fb] whitespace-nowrap shrink-0">
              {junoCount} {junoCount === 1 ? 'Juno' : 'Junos'}
            </span>
            <button
              type="button"
              onClick={handleAddJuno}
              disabled={junoCount >= MAX_JUNOS}
              aria-label="Add Juno"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#b8cfe2] transition-colors hover:bg-[#16293b] hover:text-white disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4fd8ef]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Voiceline Interval Selector */}
          <div
            className="flex items-center gap-1 rounded-lg bg-[#08101a] p-1"
            role="group"
            aria-label="Voiceline interval"
          >
            <span className="px-1.5 text-[11px] font-medium text-[#7b97ae] whitespace-nowrap shrink-0">
              Interval
            </span>
            {VOICELINE_INTERVAL_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleIntervalChange(opt.id)}
                className={`h-7 rounded-md px-2 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4fd8ef] ${
                  intervalId === opt.id
                    ? 'bg-[#1c354c] text-white'
                    : 'text-[#8ea9bf] hover:text-[#dcebf7]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="hidden h-5 w-px bg-[#1f3447] lg:block" aria-hidden="true" />

          {/* Camera View Presets */}
          <div
            className="flex items-center gap-1 rounded-lg bg-[#08101a] p-1"
            role="group"
            aria-label="Camera views"
          >
            {CAMERA_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleCameraPreset(preset.id)}
                className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4fd8ef] ${
                  cameraPreset === preset.id
                    ? 'bg-[#1c354c] text-white'
                    : 'text-[#8ea9bf] hover:text-[#dcebf7]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* Aquarium Lighting Presets */}
          <div
            className="flex items-center gap-1 rounded-lg bg-[#08101a] p-1"
            role="group"
            aria-label="Tank lighting"
          >
            {LIGHTING_ORDER.map((id) => {
              const preset = LIGHTING_PRESETS[id];
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleLightingPreset(id)}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#4fd8ef] ${
                    lightingPreset === id
                      ? 'bg-[#1c354c] text-white'
                      : 'text-[#8ea9bf] hover:text-[#dcebf7]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
