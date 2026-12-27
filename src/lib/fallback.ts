import type { Attachment } from 'svelte/attachments'

// Draws the supplementary-plane characters of `text` where the reader's fonts leave a box. Their shards of
// the composer's outlines are small and come last in the stack, so they are fetched without first asking
// whether an installed font draws them: that check reads a canvas, and while a face earlier in the stack is
// still loading it takes the box for a glyph. The loader reads the document, so it is imported in the
// browser only. Chrome keeps the box it shaped before a shard arrived for as long as the element's font
// settings stay the same, so each shard that loads leaves an unseen letter spacing of its own, and the text
// is shaped again with the shard.
export const fallbackText = (text: string | null | undefined): Attachment<HTMLElement> => node => {
  const rare = [...text ?? ''].filter(char => char.codePointAt(0)! > 0xffff).join('')
  if (!rare) return
  let loaded = 0
  const reshape = (event: FontFaceSetLoadEvent) => {
    if (!event.fontfaces.some(face => face.family.replace(/"/g, '') === 'IDS Fallback Shared')) return
    node.style.letterSpacing = `${++loaded / 10000}em`
  }
  document.fonts.addEventListener('loadingdone', reshape)
  void import('../../node_modules/ids-input/src/svelte/fallback-font.js').then(({ loadFallbackText }) => loadFallbackText(rare))
  return () => document.fonts.removeEventListener('loadingdone', reshape)
}
