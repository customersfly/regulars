import type { Attachment } from 'svelte/attachments';

/**
 * Shows a picked file in an `<img>` before it is uploaded. The object URL is
 * revoked when the file changes or the image goes, since it pins the whole
 * file in memory until it is.
 */
export const fileSrc =
  (file: File): Attachment<HTMLImageElement> =>
  (img) => {
    const url = URL.createObjectURL(file);
    img.src = url;
    return () => URL.revokeObjectURL(url);
  };
