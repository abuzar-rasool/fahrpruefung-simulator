/// <reference types="vite/client" />

interface Window {
  posthog?: any;
  webkitAudioContext?: typeof AudioContext;
  fahrsim?: Record<string, unknown>;
  SIMDBG?: any;
  LIVELOG?: any;
  CITY?: any;
}

interface Performance {
  memory?: { usedJSHeapSize: number; totalJSHeapSize: number };
}

interface Navigator {
  keyboard?: { getLayoutMap(): Promise<Map<string, string>>; lock?(keyCodes: string[]): Promise<void> };
}
