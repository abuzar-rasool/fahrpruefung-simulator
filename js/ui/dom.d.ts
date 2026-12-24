export declare const $: (id: string) => any;
export declare const $$: (selector: string) => any[];
export declare const $1: (selector: string) => any;
export declare const isEn: () => boolean;
export declare const tx: (de: string, en: string) => string;
export declare const bi: (de: string, en: string) => string;
export const biPair: (pair: readonly string[]) => string;
export declare function pick(text: string): string;
export declare function langFromBrowser(): 'de' | 'en';
