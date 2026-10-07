import { describe, expect, it } from 'vitest';
import { createBlock, createProject, getScenes, getStatistics, NEXT_BLOCK_TYPE, validateProject } from '../src/domain';
import { exportProject, parseProjectJSON, parseKitScript, projectFromKitDatabase } from '../src/io';
import initSqlJs from 'sql.js';

describe('screenplay domain', () => {
  it('maintains stable scene IDs and numbers after insertion', () => {
    const scene = createBlock('scene', 'ИНТ. ДОМ — ДЕНЬ');
    const blocks = [createBlock('action', 'Завязка'), scene, createBlock('dialogue', 'Привет!')];
    expect(getScenes(blocks)).toEqual([{ id: scene.id, title: scene.text, blockIndex: 1, number: 1 }]);
    expect(NEXT_BLOCK_TYPE.character).toBe('dialogue');
    expect(NEXT_BLOCK_TYPE.parenthetical).toBe('dialogue');
  });
  it('counts multilingual words, scenes, dialogue and estimates pages', () => {
    expect(getStatistics([createBlock('scene', 'ИНТ. ДОМ'), createBlock('dialogue', 'Hi, мир!')]))
      .toMatchObject({ words: 4, scenes: 1, dialogues: 1, pages: 1 });
  });
  it('round-trips comments, character bible, versions and formatting', () => {
    const p = createProject('Тест');
    p.blocks[0].bold = true;
    p.comments = [{ id: 'c1', blockId: p.blocks[0].id, text: 'Заметка', createdAt: p.updatedAt }];
    p.characters = [{ id: 'actor', name: 'АННА', description: 'Врач' }];
    p.versions = [{ id: 'v1', name: 'Черновик', createdAt: p.updatedAt, blocks: structuredClone(p.blocks) }];
    expect(parseProjectJSON(exportProject(p))).toEqual(p);
    expect(() => parseProjectJSON('{')).toThrow();
    expect(() => parseProjectJSON(exportProject(p).replace('"version": 1', '"version": 2'))).toThrow();
  });
  it('rejects duplicate block IDs and preserves comments for deleted blocks', () => {
    const p = createProject();
    p.blocks.push({ ...p.blocks[0] });
    expect(() => validateProject(p)).toThrow();
    p.blocks.pop();
    p.comments = [{ id: 'c', blockId: 'missing', text: '', createdAt: p.updatedAt }];
    expect(validateProject(p).comments).toEqual(p.comments);
  });
});
describe('KIT Scenarist import', () => {
  const xml = '<scenario version="1.0"><scene_heading uuid="{scene-1}"><v><![CDATA[ИНТ. КАФЕ & БАР]]></v></scene_heading><character><v>АННА</v></character><dialog><v>Привет &amp; пока</v></dialog><scene_characters><v>АННА</v></scene_characters></scenario>';
  it('reads actual KIT XML tags, CDATA, entities and original scene UUID', () => {
    expect(parseKitScript(xml)).toMatchObject([
      { id: 'scene-1', type: 'scene', text: 'ИНТ. КАФЕ & БАР', note: 'Персонажи сцены (KIT Scenarist): АННА' },
      { type: 'character', text: 'АННА' }, { type: 'dialogue', text: 'Привет & пока' },
      { type: 'participants', text: 'АННА' },
    ]);
    expect(() => parseKitScript('<wrong/>')).toThrow();
  });
  it('imports synthetic SQLite using the real KIT schema and skips draft', async () => {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    try {
      db.run('CREATE TABLE scenario(id INTEGER, text TEXT, is_draft INTEGER); CREATE TABLE scenario_data(data_name TEXT,data_value TEXT); CREATE TABLE research(id INTEGER,type INTEGER,name TEXT,description TEXT,sort_order INTEGER)');
      db.run('INSERT INTO scenario VALUES(1,?,1),(2,?,0)', ['<scenario><action><v>Draft</v></action></scenario>', xml]);
      db.run('INSERT INTO scenario_data VALUES(?,?)', ['name', 'Тест импорта']);
      db.run('INSERT INTO research VALUES(1,101,?,?,0)', ['АННА', 'Доктор']);
      const project = projectFromKitDatabase(db);
      expect(project.title).toBe('Тест импорта');
      expect(project.blocks).toHaveLength(4);
      expect(project.characters[0]).toMatchObject({ name: 'АННА', description: 'Доктор' });
    } finally { db.close(); }
  });
});
