import { describe, expect, it } from 'vitest';
import { Packer } from 'docx';
import JSZip from 'jszip';
import { createBlock, createProject } from '../src/domain';
import { createDocxDocument } from '../src/io';

describe('screenplay DOCX', () => {
  it('exports A4 screenplay margins, Courier, headers and required paragraph geometry', async () => {
    const project = createProject();
    project.blocks = [createBlock('scene', 'инт. дом'), createBlock('character', 'анна'),
      createBlock('parenthetical', 'тихо'), createBlock('dialogue', 'Привет'),
      createBlock('character', 'борис'), createBlock('title', '(Год спустя)')];
    project.blocks[1].bold = true;
    const zip = await JSZip.loadAsync(await Packer.toBuffer(createDocxDocument(project)));
    const xml = await zip.file('word/document.xml')!.async('string');
    const styles = await zip.file('word/styles.xml')!.async('string');
    const header = await zip.file('word/header1.xml')!.async('string');
    expect(xml).toContain('w:w="11907" w:h="16840"');
    expect(xml).toContain('w:left="2126"');
    expect(xml).toContain('w:left="3827"');
    expect(xml).toContain('w:right="2126"');
    expect(xml).toContain('w:left="3119" w:right="2552"');
    expect(xml).toContain('ИНТ. ДОМ');
    expect(xml).toContain('(тихо)');
    expect(xml).toContain('Год спустя');
    expect(xml).not.toContain('(Год спустя)');
    expect(xml).toContain('<w:keepNext/>');
    expect(xml).toContain('<w:keepLines/>');
    expect(xml).not.toContain('<w:b/>');
    expect(styles).toContain('Courier New');
    expect(header).toContain('PAGE');
    expect(header).toContain('w:val="right"');
  });
  it('exports explicit formatting in free mode', async () => {
    const project = createProject();
    project.strictFormatting = false;
    project.blocks[0].bold = true;
    const zip = await JSZip.loadAsync(await Packer.toBuffer(createDocxDocument(project)));
    expect(await zip.file('word/document.xml')!.async('string')).toContain('<w:b/>');
  });
});
