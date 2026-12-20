export {};

declare global {
  interface Window {
    youristDesktop?: {
      saveTokens: (rawJson: string | null) => Promise<boolean>;
      loadTokens: () => Promise<string | null>;
      getAppInfo: () => Promise<{ platform: string; version: string; dpapiAvailable: boolean }>;
      saveJsonFile: (defaultName: string, content: string) => Promise<boolean>;
      openExternal: (url: string) => Promise<void>;
    };
  }
}
