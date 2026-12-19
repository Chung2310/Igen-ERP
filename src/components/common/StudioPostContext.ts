import { createContext } from 'react';

export type StudioPostResult = { kind: 'image' | 'video'; url: string };

export const StudioPostContext = createContext<{
  prompt: string;
  videoPrompt?: string;
  vertical: boolean;
  select: (result: StudioPostResult) => void;
} | null>(null);
