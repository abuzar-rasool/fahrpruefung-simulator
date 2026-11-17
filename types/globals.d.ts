declare const THREE: any;

interface Window {
  posthog?: any;
  webkitAudioContext?: typeof AudioContext;
  fahrsim?: Record<string, unknown>;
  SIMDBG?: any;
  LIVELOG?: any;
}

interface Navigator {
  keyboard?: { getLayoutMap(): Promise<Map<string, string>> };
}
