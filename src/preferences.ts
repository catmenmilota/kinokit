import { useEffect, useState } from 'react';
import { BLOCK_LABELS, NEXT_BLOCK_TYPE, type BlockType } from './domain';

export interface BlockTransitions { enter: BlockType; emptyEnter: BlockType; tab: BlockType; emptyTab: BlockType }
export interface EditorPreferences {
  themePreset: 'kinokit' | 'kit-scenarist' | 'notebook'; density: 'comfortable' | 'compact';
  highlightActiveLine: boolean; highlightBlocks: boolean; showSceneNumbers: boolean; showDialogueNumbers: boolean;
  navigatorPreview: boolean; navigatorLines: number; autocompleteCharacters: boolean; emptyCharacterSuggestions: boolean;
  autoParenthetical: boolean; typographyEllipsis: boolean; typographyQuotes: boolean; readingWpm: number; wordGoal: number;
  transitions: Record<BlockType, BlockTransitions>;
}
const types = Object.keys(BLOCK_LABELS) as BlockType[];
const tabNext: Record<BlockType, BlockType> = { scene:'participants', participants:'action', action:'character', character:'parenthetical', parenthetical:'dialogue', dialogue:'parenthetical', lyrics:'parenthetical', title:'action', transition:'scene', note:'action', textnote:'action' };
export const DEFAULT_PREFERENCES: EditorPreferences = {
  themePreset:'notebook', density:'comfortable', highlightActiveLine:false, highlightBlocks:false, showSceneNumbers:true,
  showDialogueNumbers:false, navigatorPreview:true, navigatorLines:2, autocompleteCharacters:true, emptyCharacterSuggestions:true,
  autoParenthetical:false, typographyEllipsis:true, typographyQuotes:true, readingWpm:130, wordGoal:1000,
  transitions:Object.fromEntries(types.map(type => [type, { enter:NEXT_BLOCK_TYPE[type], emptyEnter:NEXT_BLOCK_TYPE[type], tab:tabNext[type], emptyTab:tabNext[type] }])) as Record<BlockType, BlockTransitions>,
};
const KEY = 'kinokit-editor-preferences-v1'; const EVENT = 'kinokit-preferences';
let memory: EditorPreferences | undefined;
let memoryOnly = false;
export function getPreferences(): EditorPreferences {
  if (memoryOnly && memory) return structuredClone(memory);
  const result = structuredClone(DEFAULT_PREFERENCES);
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return structuredClone(memory ?? result);
    for (const key of Object.keys(result) as (keyof EditorPreferences)[]) {
      if (typeof result[key] === 'boolean' && typeof raw[key] === 'boolean') Object.assign(result, { [key]:raw[key] });
    }
    if (raw.themePreset === 'kinokit' || raw.themePreset === 'kit-scenarist' || raw.themePreset === 'notebook') result.themePreset = raw.themePreset;
    if (raw.density === 'compact') result.density = raw.density;
    for (const [key, min, max] of [['navigatorLines',1,5],['readingWpm',60,400],['wordGoal',100,100000]] as const) {
      if (Number.isInteger(raw[key]) && raw[key] >= min && raw[key] <= max) result[key] = raw[key];
    }
    for (const type of types) for (const key of ['enter','emptyEnter','tab','emptyTab'] as const) {
      const value = raw.transitions?.[type]?.[key];
      if (types.includes(value)) result.transitions[type][key] = value;
    }
  } catch { return structuredClone(memory ?? result); }
  memory = structuredClone(result);
  return result;
}
export function updatePreferences(patch: Partial<EditorPreferences>): void {
  const next = { ...getPreferences(), ...patch };
  memory = structuredClone(next);
  try { localStorage.setItem(KEY, JSON.stringify(next)); memoryOnly = false; } catch { memoryOnly = true; }
  window.dispatchEvent(new CustomEvent(EVENT, { detail:next }));
}
export function resetPreferences(): void { updatePreferences(structuredClone(DEFAULT_PREFERENCES)); }
export function usePreferences(): [EditorPreferences, typeof updatePreferences] {
  const [value,setValue] = useState(getPreferences);
  useEffect(() => {
    const change = (event: Event) => setValue(event instanceof CustomEvent ? event.detail : getPreferences());
    window.addEventListener(EVENT, change); window.addEventListener('storage', change);
    return () => { window.removeEventListener(EVENT,change); window.removeEventListener('storage',change); };
  }, []);
  return [value,updatePreferences];
}
