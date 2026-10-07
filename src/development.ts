import type { BlockType, Project } from './domain';

export interface TitlePage {
  title: string;
  genre: string;
  author: string;
  additional: string;
  contacts: string;
  year: string;
}
export interface Location { id: string; name: string; description: string }
export interface ResearchDocument {
  id: string;
  name: string;
  mimeType: string;
  /** Plain text for text/* documents; a data URL for images. */
  data: string;
  size: number;
  createdAt: string;
}
export interface BlockStyle { fontFamily: string; fontSize: number; indentLeft: number; indentRight: number }
export interface Suggestions {
  scenePlaces: string[];
  sceneTimes: string[];
  sceneDays: string[];
  characterStates: string[];
  transitions: string[];
}
export interface DevelopmentData {
  titlePage: TitlePage;
  logline: string;
  synopsis: string;
  locations: Location[];
  documents: ResearchDocument[];
  sceneCards: Record<string, { synopsis: string; color?: string }>;
  settings: { spellcheck: boolean; styles: Partial<Record<BlockType, BlockStyle>> };
  suggestions?: Suggestions;
}
export const MAX_DOCUMENT_SIZE = 2 * 1024 * 1024;
export const MAX_DOCUMENT_TOTAL = 8 * 1024 * 1024;
export const DEFAULT_BLOCK_STYLES: Record<BlockType, BlockStyle> = {
  scene: {fontFamily:'Courier New',fontSize:12,indentLeft:0,indentRight:0},
  action: {fontFamily:'Courier New',fontSize:12,indentLeft:0,indentRight:0},
  character: {fontFamily:'Courier New',fontSize:12,indentLeft:67.5,indentRight:0},
  dialogue: {fontFamily:'Courier New',fontSize:12,indentLeft:37.5,indentRight:37.5},
  lyrics: {fontFamily:'Courier New',fontSize:12,indentLeft:37.5,indentRight:37.5},
  parenthetical: {fontFamily:'Courier New',fontSize:12,indentLeft:55,indentRight:45},
  title: {fontFamily:'Courier New',fontSize:12,indentLeft:0,indentRight:0},
  transition: {fontFamily:'Courier New',fontSize:12,indentLeft:0,indentRight:0},
  participants: {fontFamily:'Courier New',fontSize:12,indentLeft:0,indentRight:0},
  note: {fontFamily:'Courier New',fontSize:12,indentLeft:0,indentRight:0},
  textnote: {fontFamily:'Courier New',fontSize:12,indentLeft:0,indentRight:0},
};
export const DEFAULT_SUGGESTIONS: Suggestions = {
  scenePlaces:['ИНТ.','НАТ.','ИНТ./НАТ.'],
  sceneTimes:['УТРО','ДЕНЬ','ВЕЧЕР','НОЧЬ'],
  sceneDays:['ДЕНЬ 1','ДЕНЬ 2','ДЕНЬ 3'],
  characterStates:['(ЗК)','(ВПЗ)','(по телефону)','(шёпотом)'],
  transitions:['ЗАТЕМНЕНИЕ.','СКЛЕЙКА:','ПЕРЕХОД К:','КОНЕЦ.'],
};
export function getSuggestions(project: Project): Suggestions {
  return structuredClone(project.development?.suggestions ?? DEFAULT_SUGGESTIONS);
}
export function defaultDevelopment(title = ''): DevelopmentData {
  return {titlePage:{title,genre:'',author:'',additional:'',contacts:'',year:String(new Date().getFullYear())},
    logline:'',synopsis:'',locations:[],documents:[],sceneCards:{},settings:{spellcheck:true,styles:{}},suggestions:structuredClone(DEFAULT_SUGGESTIONS)};
}
export function getDevelopment(project: Project): DevelopmentData {
  return structuredClone(project.development ?? defaultDevelopment(project.title));
}
export function parsedSceneLocation(text: string): string {
  return text.replace(/^\s*(?:ИНТ\.?\s*\/\s*НАТ\.?|ИНТ\.?|НАТ\.?|INT\.?\s*\/\s*EXT\.?|INT\.?|EXT\.?)\s*/iu,'')
    .split(/\s+[—–-]\s+/u)[0].trim();
}
export function moveScene(project: Project, sceneId: string, direction: -1 | 1): Project {
  const starts = project.blocks.flatMap((block,index)=>block.type==='scene'?[{id:block.id,index}]:[]);
  const current=starts.findIndex(scene=>scene.id===sceneId);const target=current+direction;
  if(current<0||target<0||target>=starts.length)return project;
  const prefix=project.blocks.slice(0,starts[0].index);
  const ranges=starts.map((scene,index)=>project.blocks.slice(scene.index,starts[index+1]?.index??project.blocks.length));
  [ranges[current],ranges[target]]=[ranges[target],ranges[current]];
  return {...project,blocks:[...prefix,...ranges.flat()]};
}
const isObject=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value);
const stringKeys=(value:Record<string,unknown>,keys:string[])=>keys.every(key=>typeof value[key]==='string');
export function validateDevelopment(value: unknown): DevelopmentData {
  const invalid=()=>{throw new Error('В проекте повреждены материалы разработки.');};
  if(!isObject(value)||!isObject(value.titlePage)||!stringKeys(value.titlePage,['title','genre','author','additional','contacts','year'])
    ||!stringKeys(value,['logline','synopsis'])||!Array.isArray(value.locations)||!Array.isArray(value.documents)
    ||!isObject(value.sceneCards)||!isObject(value.settings)||typeof value.settings.spellcheck!=='boolean'||!isObject(value.settings.styles))return invalid();
  if(!value.locations.every(location=>isObject(location)&&stringKeys(location,['id','name','description'])))return invalid();
  if(!value.documents.every(document=>isObject(document)&&stringKeys(document,['id','name','mimeType','data','createdAt'])
    &&typeof document.size==='number'&&Number.isFinite(document.size)&&document.size>=0&&document.size<=MAX_DOCUMENT_SIZE))return invalid();
  if(value.documents.reduce((sum,doc)=>sum+(doc as {size:number}).size,0)>MAX_DOCUMENT_TOTAL)return invalid();
  if(!Object.values(value.sceneCards).every(card=>isObject(card)&&typeof card.synopsis==='string'&&(card.color===undefined||typeof card.color==='string')))return invalid();
  if(value.suggestions!==undefined&&(!isObject(value.suggestions)||!Object.keys(DEFAULT_SUGGESTIONS).every(key=>Array.isArray((value.suggestions as Record<string,unknown>)[key])&&((value.suggestions as Record<string,unknown>)[key] as unknown[]).every(entry=>typeof entry==='string'))))return invalid();
  if(!Object.entries(value.settings.styles).every(([type,style])=>type in DEFAULT_BLOCK_STYLES&&isObject(style)&&typeof style.fontFamily==='string'
    &&typeof style.fontSize==='number'&&Number.isFinite(style.fontSize)&&style.fontSize>=8&&style.fontSize<=24
    &&['indentLeft','indentRight'].every(key=>typeof style[key]==='number'&&Number.isFinite(style[key])&&(style[key] as number)>=0&&(style[key] as number)<=80)))return invalid();
  return structuredClone(value) as unknown as DevelopmentData;
}
