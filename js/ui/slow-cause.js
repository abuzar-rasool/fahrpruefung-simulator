const SLOW_SECONDS = 30;
const NO_GRAPHICS_CARD = /swiftshader|llvmpipe|softpipe|software|basic render/i;

const CAUSES = [
  {
    id: 'software',
    when: ({ chip }) => NO_GRAPHICS_CARD.test(chip),
    text: ['Dein Browser zeichnet ohne die Grafikkarte.', 'Your browser is drawing without the graphics card.'],
    step: [
      'Schalte in den Browser-Einstellungen die Hardwarebeschleunigung ein und starte den Browser neu.',
      'Turn on hardware acceleration in the browser settings and restart the browser.',
    ],
  },
  {
    id: 'saver',
    when: ({ slowSide }) => slowSide === 'screen',
    text: [
      'Dein Browser zeigt nur etwa 30 Bilder pro Sekunde, obwohl dein Computer mehr schafft.',
      'Your browser shows only about 30 pictures per second, although your computer can do more.',
    ],
    step: [
      'Schließe das Netzteil an oder schalte den Energiesparmodus aus.',
      'Plug in the charger or turn off battery saver.',
    ],
  },
  {
    id: 'busy',
    when: ({ slowSide }) => slowSide === 'script' || slowSide === 'other',
    text: ['Dein Computer hat zu viel gleichzeitig zu tun.', 'Your computer has too much to do at once.'],
    step: ['Schließe andere Tabs und Programme.', 'Close other tabs and programs.'],
  },
  {
    id: 'webgpu',
    when: ({ renderer, webgpuOffered }) => renderer === 'webgl' && !webgpuOffered,
    text: [
      'Dein Browser bietet die schnelle Grafikschnittstelle WebGPU nicht an.',
      'Your browser does not offer the fast graphics interface WebGPU.',
    ],
    step: [
      'Aktualisiere den Browser oder nimm die neueste Version von Chrome oder Edge.',
      'Update the browser or use the latest version of Chrome or Edge.',
    ],
  },
  {
    id: 'graphics',
    when: ({ slowSide }) => slowSide === 'graphics',
    text: ['Deine Grafikkarte ist am Limit.', 'Your graphics card is at its limit.'],
    step: [
      'Mach das Browserfenster kleiner oder stelle in den Einstellungen „Grafik“ auf „Sparsam“.',
      'Make the browser window smaller or set “Graphics” to “Low” in the settings.',
    ],
  },
];

export function slowCause({ slowSeconds = 0, ...report }) {
  if (slowSeconds < SLOW_SECONDS) return null;
  const cause = CAUSES.find(({ when }) =>
    when({ chip: '', renderer: '', webgpuOffered: true, slowSide: null, ...report }),
  );
  return cause ? { id: cause.id, text: cause.text, step: cause.step } : null;
}
