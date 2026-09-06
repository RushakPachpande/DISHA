export const FILE_PREFIX = 'file:';
export const LINK_PREFIX = 'link:';
export const VIDEO_NONE = '__none__';
export const VIDEO_CLEAR = '__clear__';

export type ChairmanMapping = {
  id: string;
  firstNameKey: string;
  sourceType: 'FILE' | 'URL';
  filename: string | null;
  sourceUrl: string | null;
};

export function assignmentPayload(value: string, mappings: ChairmanMapping[]) {
  if (value === VIDEO_NONE || value === VIDEO_CLEAR) {
    return { chairmanVideoFilename: null, chairmanVideoUrl: null };
  }
  if (value.startsWith(FILE_PREFIX)) {
    return { chairmanVideoFilename: value.slice(FILE_PREFIX.length), chairmanVideoUrl: null };
  }
  if (value.startsWith(LINK_PREFIX)) {
    const mapped = mappings.find((v) => v.id === value.slice(LINK_PREFIX.length));
    return { chairmanVideoFilename: null, chairmanVideoUrl: mapped?.sourceUrl ?? null };
  }
  if (value.startsWith('url:')) {
    return { chairmanVideoFilename: null, chairmanVideoUrl: value.slice(4) };
  }
  return { chairmanVideoFilename: value, chairmanVideoUrl: null };
}
