import { totalFiles } from '@/shared/data/file-bytes';
import type { LibraryRepository, SentenceRecord, SyllableRecord, UiTextRecord } from './library.repository';
import type { AssetSource, SourceItem } from './library.source';

const syllableItem = (row: SyllableRecord): SourceItem => ({
  asset: {
    id: row.id,
    type: 'syllable',
    languageCode: row.languageCode,
    text: row.text,
    gloss: null,
    tags: [],
    pronunciation: null,
    audioState: row.audioKey === null ? 'missing' : 'linked',
    audioUrl: row.audioKey === null ? null : `/api/syllables/${row.id}/audio`,
    soundsWithAudio: null,
    soundsTotal: null,
    targets: [{ type: 'syllable', id: row.id }],
    files: totalFiles([{ key: row.audioKey, bytes: row.audioBytes }]),
  },
  detail: { type: 'syllable' },
});

const sentenceItem = (row: SentenceRecord): SourceItem => ({
  asset: {
    id: row.id,
    type: 'sentence',
    languageCode: row.languageCode,
    text: row.text,
    gloss: row.gloss,
    tags: [],
    pronunciation: null,
    audioState: row.audioKey === null ? 'missing' : 'linked',
    audioUrl: row.audioKey === null ? null : `/api/sentences/${row.id}/audio`,
    soundsWithAudio: null,
    soundsTotal: null,
    targets: [{ type: 'sentence', id: row.id }],
    files: totalFiles([{ key: row.audioKey, bytes: row.audioBytes }]),
  },
  detail: { type: 'sentence' },
});

const uiTextItem = (row: UiTextRecord): SourceItem => ({
  asset: {
    id: row.id,
    type: 'ui_text',
    languageCode: row.languageCode,
    text: row.text,
    gloss: null,
    tags: [],
    pronunciation: null,
    audioState: row.audioKey === null ? 'missing' : 'linked',
    audioUrl: row.audioKey === null ? null : `/api/ui-texts/${row.id}/audio`,
    soundsWithAudio: null,
    soundsTotal: null,
    targets: [{ type: 'ui_text', id: row.id }],
    files: totalFiles([{ key: row.audioKey, bytes: row.audioBytes }]),
  },
  detail: { type: 'ui_text' },
});

/** The library's own assets (syllables, sentences, UI text) as a read source (phonics supplies the rest). */
export function libraryOwnSources(repository: LibraryRepository): AssetSource[] {
  return [
    {
      types: ['syllable'],
      list: async (languageCode) => (await repository.syllables.list(languageCode)).map(syllableItem),
      find: async (id) => {
        const row = await repository.syllables.find(id);
        return row ? syllableItem(row) : undefined;
      },
    },
    {
      types: ['sentence'],
      list: async (languageCode) => (await repository.sentences.list(languageCode)).map(sentenceItem),
      find: async (id) => {
        const row = await repository.sentences.find(id);
        return row ? sentenceItem(row) : undefined;
      },
    },
    {
      types: ['ui_text'],
      list: async (languageCode) => (await repository.uiTexts.list(languageCode)).map(uiTextItem),
      find: async (id) => {
        const row = await repository.uiTexts.find(id);
        return row ? uiTextItem(row) : undefined;
      },
    },
  ];
}
